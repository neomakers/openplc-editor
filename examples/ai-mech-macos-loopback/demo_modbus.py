#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Run the 0→1→0 exercise against the AI-Mech OpenPLC bridge on loopback."""
import argparse
import socket
import struct
import sys
import time


def receive(sock, count):
    data = bytearray()
    while len(data) < count:
        block = sock.recv(count - len(data))
        if not block:
            raise OSError('响应未完成，连接已关闭')
        data.extend(block)
    return bytes(data)


def transact(sock, ident, pdu):
    sock.sendall(struct.pack('>HHHB', ident, 0, len(pdu)+1, 1) + pdu)
    transaction, protocol, length, unit = struct.unpack('>HHHB', receive(sock, 7))
    if transaction != ident or protocol != 0 or unit != 1 or not 2 <= length <= 254:
        raise ValueError('无效的 Modbus 响应头')
    reply = receive(sock, length-1)
    if reply[0] & 0x80:
        raise ValueError(f'Modbus 异常：{reply.hex()}')
    return reply


def main():
    parser = argparse.ArgumentParser(description='仅连接 127.0.0.1 的 OpenPLC 教学演练')
    parser.add_argument('--port', type=int, default=15020)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('端口须在 1–65535')
    try:
        with socket.create_connection(('127.0.0.1', args.port), timeout=3) as sock:
            for ident, value in enumerate((0, 1, 0), 1):
                write = struct.pack('>BHH', 5, 0, 0xff00 if value else 0)
                if transact(sock, ident*2-1, write) != write:
                    raise ValueError('写入回显不匹配')
                time.sleep(0.05)
                read = transact(sock, ident*2, bytes([1, 0, 0, 0, 2]))
                if len(read) != 3 or read[:2] != bytes([1, 1]):
                    raise ValueError('读取响应长度或功能码错误')
                inp, out = read[2] & 1, (read[2] >> 1) & 1
                print(f'输入={inp} 输出={out}', flush=True)
                if inp != value or out != value:
                    raise ValueError('输出与预期不符')
    except (OSError, ValueError) as exc:
        print(f'演练未完成：{exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
