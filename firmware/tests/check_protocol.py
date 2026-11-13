"""Host-only protocol checks. Never sends generated samples to the Site."""
import binascii
from pathlib import Path
import struct
import subprocess
import tempfile

source = Path(__file__).resolve().with_name("protocol_test.c")
with tempfile.TemporaryDirectory(prefix="paw-protocol-") as tmp:
    binary = str(Path(tmp) / "protocol_test")
    subprocess.run(["cc", "-std=c11", "-Wall", "-Wextra", "-Werror",
                    "-fsanitize=address,undefined", str(source), "-o", binary], check=True)
    actual = subprocess.check_output([binary], text=True).strip()
payload = struct.pack("<4BIIIH6h", 0xa5, 0x5a, 1, 1, 0x12345678,
                      50, 1000, 50, -32768, -1, 0, 1, 12345, 32767)
expected = payload + struct.pack("<H", binascii.crc_hqx(payload, 0xffff))
assert actual == expected.hex(), (actual, expected.hex())
print("PASS: independent little-endian/CRC fixture, signed extremes, 256 bit flips, noise and 32 missing-byte recovery cases")
