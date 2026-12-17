import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, existsSync, readFileSync, utimesSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'deploy', 'backup-raspberry-pi.sh');
const DISK_UUID = 'CC287C11287BF932';

function stub(binDir, name, body) {
    const file = path.join(binDir, name);
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(file, 0o755);
}

// Builds a fake Pi: a "disk" folder whose paths findmnt reports with the
// backup UUID, an "sd" folder reported with another UUID, and stubs for
// id, vcgencmd, findmnt and docker.
function setup(t, { paperless = false, exportOnDisk = true } = {}) {
    const dir = mkdtempSync(path.join(tmpdir(), 'pi-backup-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const bin = path.join(dir, 'bin');
    const disk = path.join(dir, 'disk');
    const sd = path.join(dir, 'sd');
    const backupDir = path.join(disk, 'pi-backup');
    const exportDir = path.join(exportOnDisk ? disk : sd, 'paperless-export');
    for (const d of [bin, backupDir, sd, exportDir]) mkdirSync(d, { recursive: true });

    writeFileSync(path.join(sd, '.env'), 'SECRET=1\n');
    writeFileSync(path.join(sd, 'cmdline.txt'), 'console=tty1\n');

    stub(bin, 'id', 'echo 0');
    stub(bin, 'vcgencmd', 'echo "throttled=${FAKE_THROTTLED}"');
    stub(bin, 'findmnt', `target="\${@: -1}"
case "$target" in
  ${disk}*) echo "\${FAKE_DISK_UUID}" ;;
  *) echo "1111-2222" ;;
esac`);
    stub(bin, 'docker', `echo "$PWD $*" >> "${path.join(dir, 'docker.log')}"`);

    const config = path.join(dir, 'backup.conf');
    writeFileSync(config, [
        `BACKUP_DISK_UUID="${DISK_UUID}"`,
        `BACKUP_DIR="${backupDir}"`,
        'KEEP_DAYS=14',
        `CONFIG_PATHS=("${path.join(sd, '.env')}" "${path.join(sd, 'cmdline.txt')}" "${path.join(sd, 'missing')}")`,
        `PAPERLESS_COMPOSE_DIR="${paperless ? sd : ''}"`,
        `PAPERLESS_EXPORT_DIR="${exportDir}"`,
        '',
    ].join('\n'));

    const run = (env = {}) => spawnSync('bash', [SCRIPT], {
        encoding: 'utf8',
        env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            BACKUP_CONFIG: config,
            FAKE_THROTTLED: '0x0',
            FAKE_DISK_UUID: DISK_UUID.toLowerCase(),
            ...env,
        },
    });
    return { dir, backupDir, run, dockerLog: path.join(dir, 'docker.log') };
}

test('backs up configuration onto the disk and prunes old archives', (t) => {
    const { backupDir, run } = setup(t);
    mkdirSync(path.join(backupDir, 'config'));
    const old = path.join(backupDir, 'config', 'config-2020-01-01_0330.tar.gz');
    writeFileSync(old, '');
    const longAgo = new Date('2020-01-01T03:30:00Z');
    utimesSync(old, longAgo, longAgo);

    const result = run();
    assert.equal(result.status, 0, result.stderr);
    const archives = readdirSync(path.join(backupDir, 'config'));
    assert.equal(archives.length, 1);
    assert.match(archives[0], /^config-\d{4}-\d{2}-\d{2}_\d{4}\.tar\.gz$/);
    const listing = execFileSync('tar', ['-tzf', path.join(backupDir, 'config', archives[0])], { encoding: 'utf8' });
    assert.match(listing, /\.env/);
    assert.match(listing, /cmdline\.txt/);
    assert.ok(existsSync(path.join(backupDir, 'LAST_SUCCESS')));
    assert.match(result.stdout, /missing fehlt/);
});

for (const throttled of ['0x50005', '0x50000', '0x1']) {
    test(`refuses to write on undervoltage (${throttled})`, (t) => {
        const { backupDir, run } = setup(t);
        const result = run({ FAKE_THROTTLED: throttled });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /Unterspannung/);
        assert.deepEqual(readdirSync(backupDir), []);
    });
}

test('allows past throttling that is not undervoltage', (t) => {
    const { run } = setup(t);
    const result = run({ FAKE_THROTTLED: '0x20000' });
    assert.equal(result.status, 0, result.stderr);
});

test('refuses to write when the backup disk is not mounted', (t) => {
    const { backupDir, run } = setup(t);
    const result = run({ FAKE_DISK_UUID: '' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /nicht auf der Backup-Platte/);
    assert.deepEqual(readdirSync(backupDir), []);
});

test('runs the Paperless exporter when configured', (t) => {
    const { dockerLog, run } = setup(t, { paperless: true });
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(dockerLog, 'utf8'), /compose exec -T webserver document_exporter \.\.\/export --no-progress-bar/);
});

test('refuses the Paperless export when its folder is on the SD card', (t) => {
    const { backupDir, dockerLog, run } = setup(t, { paperless: true, exportOnDisk: false });
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /SD-Karte/);
    assert.equal(existsSync(dockerLog), false);
    assert.equal(existsSync(path.join(backupDir, 'LAST_SUCCESS')), false);
});
