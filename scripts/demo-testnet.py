#!/usr/bin/env python3
"""Run the whole payouts story on Stellar TESTNET with throwaway accounts.

A sponsor funds a program with test USDC, an issuer certifies a class of three
with one transaction, and the students claim. Then the refusals: a second
claim, a revoked certificate, and a stolen certificate. Last, an expired
program refunds its sponsor.

Needs only Python 3 and the Stellar CLI 30+. Keys live in a temporary folder
that is deleted at the end. Every line marked "tx" is a real transaction.
"""

import hashlib
import json
import random
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IDS = json.loads((ROOT / "deployments/testnet.json").read_text())
USDC = "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
USDC_CONTRACT = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
UNIT = 10_000_000  # Stellar assets have 7 decimals
NET = [
    "--rpc-url", "https://soroban-testnet.stellar.org",
    "--network-passphrase", "Test SDF Network ; September 2015",
]
CONFIG = tempfile.TemporaryDirectory(prefix="asterism-demo-")


class Failed(Exception):
    pass


def stellar(*args):
    """Runs the CLI. Returns (stdout, transaction hash or None)."""
    cmd = ["stellar", "--config-dir", CONFIG.name, *map(str, args)]
    done = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if done.returncode != 0:
        raise Failed(done.stderr)
    tx = re.search(r"\b[0-9a-f]{64}\b", done.stderr)
    return done.stdout.strip(), tx and tx.group(0)


def invoke(contract, source, function, *args, send="yes"):
    # Ids are given out in order, so someone else creating at the same moment can
    # make a transaction fail ("trapped"). It changed nothing: prepare it again
    # after a random wait, so the same two do not clash twice.
    for left in (4, 3, 2, 1, 0):
        try:
            return stellar("contract", "invoke", "--id", contract, "--source-account", source,
                           *NET, "--send", send, "--", function, *args)
        except Failed as e:
            if left == 0 or "trapped" not in str(e).lower():
                raise
            time.sleep(random.uniform(0, 8))


def read(contract, function, *args):
    return json.loads(invoke(contract, "sponsor", function, *args, send="no")[0])


def say(text, tx=None):
    print(f"  {text}" + (f"\n      tx https://stellar.expert/explorer/testnet/tx/{tx}" if tx else ""),
          flush=True)


def account(name):
    stellar("keys", "generate", name, "--fund", *NET)
    return stellar("keys", "address", name)[0]


def leaf_hash(leaf):
    return hashlib.sha256(b"\x00" + leaf).digest()


def merkle(leaves):
    """Root and proofs with the registry's rules: sorted pairs, odd node carried up."""
    level, proofs = leaves, [[] for _ in leaves]
    at = list(range(len(leaves)))
    while len(level) > 1:
        for i, pos in enumerate(at):
            if pos ^ 1 < len(level):
                proofs[i].append(level[pos ^ 1])
        level = [
            hashlib.sha256(b"\x01" + b"".join(sorted(level[i:i + 2]))).digest()
            if i + 1 < len(level) else level[i]
            for i in range(0, len(level), 2)
        ]
        at = [pos // 2 for pos in at]
    return level[0], proofs


def expect_refusal(what, code, *args):
    try:
        invoke(*args)
    except Failed as e:
        if f"Error(Contract, #{code})" in str(e):
            say(f"REFUSED (error {code}): {what}")
            return
        raise
    raise Failed(f"this should have been refused: {what}")


def main():
    registry, payouts = IDS["registry"], IDS["payouts"]
    people = ["sponsor", "issuer", "amina", "bello", "chidi"]
    print("1. Create five throwaway accounts")
    with ThreadPoolExecutor(5) as pool:
        addr = dict(zip(people, pool.map(account, people)))
    students = people[2:]
    say("funded with test XLM; the students have never held USDC")

    print("2. The sponsor buys test USDC and opens a program")
    stellar("tx", "new", "change-trust", "--source-account", "sponsor", *NET, "--line", USDC)
    _, tx = stellar("tx", "new", "path-payment-strict-receive", "--source-account", "sponsor", *NET,
                    "--send-asset", "native", "--send-max", 2_000 * UNIT,
                    "--destination", addr["sponsor"], "--dest-asset", USDC, "--dest-amount", 31 * UNIT)
    say("bought 31 test USDC on the testnet exchange", tx)
    schema, _ = invoke(registry, "issuer", "register_schema", "--creator", addr["issuer"],
                       "--name", "stipend", "--version", 1, "--fields_hash", "00" * 32, "--revocable", "true")

    def program(deadline, amount):
        pid, _ = invoke(payouts, "sponsor", "create_program", "--sponsor", addr["sponsor"],
                        "--issuer", addr["issuer"], "--schema_id", schema.strip('"'),
                        "--token", USDC_CONTRACT, "--deadline", deadline)
        pid = pid.strip('"')
        _, tx = invoke(payouts, "sponsor", "fund", "--from", addr["sponsor"], "--id", pid,
                       "--amount", amount * UNIT)
        return pid, tx

    main_id, tx = program(int(time.time()) + 7 * 86_400, 30)
    say(f"program {main_id} funded with 30 USDC", tx)
    short_deadline = int(time.time()) + 45
    short_id, _ = program(short_deadline, 1)

    print("3. The issuer certifies the whole class in one transaction")
    amount = 10 * UNIT
    certs = [hashlib.sha256(f"certificate of {s} {time.time_ns()}".encode()).hexdigest() for s in students]
    leaves = [
        leaf_hash(bytes.fromhex(read(payouts, "entitlement_leaf", "--id", main_id, "--recipient", addr[s],
                                     "--period", 1, "--amount", amount, "--certificate_hash", c)))
        for s, c in zip(students, certs)
    ]
    root, proofs = merkle(leaves)
    batch, tx = invoke(registry, "issuer", "issue_batch", "--issuer", addr["issuer"],
                       "--schema_id", schema.strip('"'), "--root", root.hex())
    batch = batch.strip('"')
    say(f"batch {batch} certifies {', '.join(students)}", tx)

    def claim(i, source=None):
        source = source or students[i]
        return (payouts, source, "claim", "--recipient", addr[source], "--id", main_id,
                "--attestation_id", batch, "--period", 1, "--amount", amount,
                "--certificate_hash", certs[i], "--proof", json.dumps([p.hex() for p in proofs[i]]))

    print("4. Amina claims her stipend")
    _, tx = invoke(*claim(0))
    got = int(read(USDC_CONTRACT, "balance", "--id", addr["amina"]))
    if got != amount:
        raise Failed(f"Amina holds {got}, expected {amount}")
    say("PAID 10 USDC; the claim also created her USDC trustline", tx)
    expect_refusal("Amina claims a second time", 8, *claim(0))

    print("5. The issuer revokes only Bello's certificate")
    _, tx = invoke(registry, "issuer", "revoke_leaf", "--caller", addr["issuer"], "--id", batch,
                   "--leaf_hash", leaves[1].hex(), "--proof", json.dumps([p.hex() for p in proofs[1]]))
    say("revoked", tx)
    expect_refusal("Bello claims with a revoked certificate", 13, *claim(1))
    expect_refusal("Bello tries to use Chidi's certificate", 12, *claim(2, "bello"))
    _, tx = invoke(*claim(2))
    say("PAID 10 USDC to Chidi, whose certificate is still valid", tx)

    print("6. A program past its deadline refunds the sponsor")
    time.sleep(max(0, short_deadline + 6 - time.time()))
    _, tx = invoke(payouts, "sponsor", "refund", "--id", short_id)
    say("1 USDC returned", tx)
    left = int(read(payouts, "get_program", "--id", main_id)["balance"])
    if left != 10 * UNIT:
        raise Failed(f"program holds {left}, expected {10 * UNIT}")
    print("\nAll checks passed.")


if __name__ == "__main__":
    try:
        main()
    except Failed as e:
        sys.exit(f"\nDemo failed:\n{e}")
    finally:
        CONFIG.cleanup()
