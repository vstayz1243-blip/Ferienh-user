import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'deploy', 'migrate-paperless-to-disk.sh');
const UUID = 'CC287C11287BF932';
const FSTAB_LINE = `UUID=${UUID} /mnt/external ntfs3 rw,uid=1000,gid=1000,noauto,nofail 0 0`;

function stub(bin, name, body) {
    const file = path.join(bin, name);
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(file, 0o755);
}

// A fake Pi: "mount" swaps the SD mount point folder with the disk folder, so
// mounting really hides what lies on the SD card, like on the real system.
function setup(t) {
    const dir = mkdtempSync(path.join(tmpdir(), 'migrate-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const bin = path.join(dir, 'bin');
    const mountPoint = path.join(dir, 'mnt-external');
    const disk = path.join(dir, 'disk');
    const sdHidden = path.join(dir, 'sd-hidden');
    const compose = path.join(dir, 'paperless');
    const state = path.join(dir, 'state');
    for (const d of [bin, disk, compose, state, path.join(mountPoint, 'paperless', 'media', 'documents')]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(mountPoint, 'paperless', 'media', 'documents', 'rechnung.pdf'), 'PDF-Inhalt');
    mkdirSync(path.join(mountPoint, 'paperless', 'export'));
    writeFileSync(path.join(compose, 'compose.yaml'), 'services: {}\n');
    writeFileSync(path.join(disk, 'privat.txt'), 'vorhandene Daten auf der Platte');
    const fstab = path.join(dir, 'fstab');
    writeFileSync(fstab, `# fstab\nPARTUUID=abc / ext4 defaults 0 1\n${FSTAB_LINE}\n`);

    stub(bin, 'id', 'echo 0');
    stub(bin, 'vcgencmd', 'echo "throttled=${FAKE_THROTTLED:-0x0}"');
    stub(bin, 'blkid', '[ -z "$FAKE_NO_DISK" ] && echo /dev/sda1');
    stub(bin, 'findmnt', `[ -f "${state}/mounted" ] && case "\${@: -1}" in ${mountPoint}*) echo ${UUID} ;; esac; true`);
    stub(bin, 'mount', `[ -f "${state}/mounted" ] && exit 32
mv "${mountPoint}" "${sdHidden}" && mv "${disk}" "${mountPoint}" && touch "${state}/mounted"`);
    stub(bin, 'umount', `[ -f "${state}/mounted" ] || exit 32
mv "${mountPoint}" "${disk}" && mv "${sdHidden}" "${mountPoint}" && rm "${state}/mounted"`);
    stub(bin, 'chattr', `echo "$1 $([ -f "${state}/mounted" ] && echo disk || echo sd)" >> "${state}/chattr"`);
    stub(bin, 'systemctl', 'true');
    stub(bin, 'docker', `echo "$*" >> "${state}/docker"
if [ "$2" = ps ]; then [ -z "$FAKE_PAPERLESS_DOWN" ] && echo abc123; fi; true`);
    stub(bin, 'sleep', 'true');

    const run = (env = {}) => spawnSync('bash', [SCRIPT], {
        encoding: 'utf8',
        env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            MOUNT_POINT: mountPoint,
            PAPERLESS_COMPOSE_DIR: compose,
            FSTAB: fstab,
            SD_KEEP_DIR: path.join(dir, 'sd-keep'),
            ...env
        }
    });
    const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
    return { dir, mountPoint, disk, state, fstab, run, read, keep: path.join(dir, 'sd-keep') };
}

test('moves Paperless onto the disk, keeps the SD copy and mounts at boot', (t) => {
    const s = setup(t);
    const result = s.run();
    assert.equal(result.status, 0, result.stderr + result.stdout);
    // The disk is mounted and holds an identical copy plus its old content.
    assert.ok(existsSync(path.join(s.state, 'mounted')));
    assert.equal(s.read(path.join(s.mountPoint, 'paperless', 'media', 'documents', 'rechnung.pdf')), 'PDF-Inhalt');
    assert.ok(existsSync(path.join(s.mountPoint, 'privat.txt')));
    assert.ok(existsSync(path.join(s.mountPoint, 'paperless', 'consume')));
    assert.ok(existsSync(path.join(s.mountPoint, 'pi-backup')));
    // The SD originals are kept aside, untouched.
    assert.equal(s.read(path.join(s.keep, 'paperless', 'media', 'documents', 'rechnung.pdf')), 'PDF-Inhalt');
    // fstab: no noauto, mounted before Docker; backup of the old file kept.
    const fstab = s.read(s.fstab);
    assert.doesNotMatch(fstab, /noauto/);
    assert.match(fstab, /nofail,x-systemd\.before=docker\.service/);
    assert.match(fstab, /^PARTUUID=abc \/ ext4 defaults 0 1$/m);
    assert.match(s.read(s.fstab + '.vor-umzug'), /noauto/);
    // The SD mount point is locked while the disk is unmounted.
    assert.equal(s.read(path.join(s.state, 'chattr')), '+i sd\n');
    assert.deepEqual(s.read(path.join(s.state, 'docker')).trim().split('\n'), ['compose down', 'compose up -d', 'compose ps --status running -q']);
    assert.match(result.stdout, /sudo rm -r /);
});

test('refuses to start on undervoltage and changes nothing', (t) => {
    const s = setup(t);
    const result = s.run({ FAKE_THROTTLED: '0x50005' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Unterspannung/);
    assert.equal(s.read(path.join(s.state, 'docker')), '');
    assert.ok(existsSync(path.join(s.mountPoint, 'paperless', 'media', 'documents', 'rechnung.pdf')));
});

test('refuses to start when the disk is missing', (t) => {
    const s = setup(t);
    const result = s.run({ FAKE_NO_DISK: '1' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /nicht gefunden/);
    assert.equal(s.read(path.join(s.state, 'docker')), '');
});

test('restores the previous state when Paperless does not start', (t) => {
    const s = setup(t);
    const result = s.run({ FAKE_PAPERLESS_DOWN: '1' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Stelle den vorherigen Zustand wieder her/);
    assert.ok(!existsSync(path.join(s.state, 'mounted')), 'disk must be unmounted again');
    assert.equal(s.read(path.join(s.mountPoint, 'paperless', 'media', 'documents', 'rechnung.pdf')), 'PDF-Inhalt');
    assert.ok(!existsSync(s.keep), 'SD folders must be moved back');
    assert.match(s.read(s.fstab), /noauto/);
    assert.match(s.read(path.join(s.state, 'chattr')), /^\+i sd\n-i sd\n$/);
    const docker = s.read(path.join(s.state, 'docker')).trim().split('\n');
    assert.equal(docker.at(-1), 'compose up -d');
});

test('stops when the migration has already been done', (t) => {
    const s = setup(t);
    assert.equal(s.run().status, 0);
    rmSync(s.keep, { recursive: true });
    const again = s.run();
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /schon gelaufen/);
    assert.equal(readdirSync(s.mountPoint).includes('paperless'), true);
});

test('accepts empty leftover paperless folders on the disk', (t) => {
    const s = setup(t);
    mkdirSync(path.join(s.disk, 'paperless', 'media'), { recursive: true });
    mkdirSync(path.join(s.disk, 'paperless', 'postgres'));
    const result = s.run();
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(s.read(path.join(s.mountPoint, 'paperless', 'media', 'documents', 'rechnung.pdf')), 'PDF-Inhalt');
});

test('refuses to copy over existing files on the disk and restores', (t) => {
    const s = setup(t);
    mkdirSync(path.join(s.disk, 'paperless'));
    writeFileSync(path.join(s.disk, 'paperless', 'alt.pdf'), 'alt');
    const result = s.run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /schon Dateien in paperless/);
    assert.ok(!existsSync(path.join(s.state, 'mounted')));
    assert.equal(s.read(path.join(s.mountPoint, 'paperless', 'media', 'documents', 'rechnung.pdf')), 'PDF-Inhalt');
    assert.equal(s.read(path.join(s.disk, 'paperless', 'alt.pdf')), 'alt');
});
