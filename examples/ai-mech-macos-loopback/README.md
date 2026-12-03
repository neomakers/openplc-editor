# OpenPLC Apple Silicon loopback lab

A small, loopback-only teaching bridge for an OpenPLC Editor 4.4.0 simulator build. It runs the editor-generated WebAssembly program and translates Modbus TCP to the simulator serial RTU interface. This is an independent teaching adapter, not an official OpenPLC TCP server. No physical device is used.

See [MACOS-LAB.md](MACOS-LAB.md) for the verified setup, limitations and reproducible 0 → 1 → 0 exercise. Code and example: GPL-3.0-only; OpenPLC remains subject to its own licenses.

Four independently writable simulated inputs and a 16-case truth table: [four-input lab](FOUR-INPUT-LAB.md).
