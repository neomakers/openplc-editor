#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Print the 16 observed states of the local four-input OpenPLC exercise."""
import argparse
import socket
import struct
import sys
from demo_modbus import transact


def main():
    parser = argparse.ArgumentParser(description='OpenPLC 四输入仿真真值表，仅限本机')
    parser.add_argument('--port', type=int, default=15021)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('端口须在 1–65535')
    try:
        with socket.create_connection(('127.0.0.1', args.port), timeout=3) as sock:
            ident = 0
            for mask in range(16):
                for i in range(4):
                    ident += 1
                    req = struct.pack('>BHH', 5, i, 0xff00 if mask & (1 << i) else 0)
                    if transact(sock, ident, req) != req:
                        raise ValueError('输入写入回显不匹配')
                ident += 1
                reply = transact(sock, ident, bytes([1, 0, 0, 0, 5]))
                if len(reply) != 3 or reply[:2] != bytes([1, 1]):
                    raise ValueError('读取响应不匹配')
                actual = reply[2]
                expected = mask | (16 if mask == 15 else 0)
                if actual != expected:
                    raise ValueError('程序输出与真值表不一致')
                print('{} -> {}'.format(' '.join(str((mask >> i) & 1) for i in range(4)), (actual >> 4) & 1), flush=True)
    except (OSError, ValueError) as exc:
        print('演练未完成：{}'.format(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
