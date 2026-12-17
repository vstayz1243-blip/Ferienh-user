import { createServer } from 'node:net';

// Minimal SMTP server that pushes every DATA payload into `mails`.
export function startFakeSmtp(mails) {
    const server = createServer((socket) => {
        socket.setEncoding('utf8');
        let buffer = '';
        let inData = false;
        let data = '';
        socket.write('220 fake.smtp.test ESMTP\r\n');
        socket.on('data', (chunk) => {
            buffer += chunk;
            let index;
            while ((index = buffer.indexOf('\r\n')) !== -1) {
                const line = buffer.slice(0, index);
                buffer = buffer.slice(index + 2);
                if (inData) {
                    if (line === '.') {
                        inData = false;
                        mails.push(data);
                        data = '';
                        socket.write('250 OK queued\r\n');
                    } else {
                        data += line + '\n';
                    }
                    continue;
                }
                const command = line.slice(0, 4).toUpperCase();
                if (command === 'EHLO' || command === 'HELO') socket.write('250-fake.smtp.test\r\n250 8BITMIME\r\n');
                else if (command === 'DATA') { inData = true; socket.write('354 End data with <CR><LF>.<CR><LF>\r\n'); }
                else if (command === 'QUIT') { socket.write('221 Bye\r\n'); socket.end(); }
                else socket.write('250 OK\r\n');
            }
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}
