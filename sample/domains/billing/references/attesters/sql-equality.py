"""Attester: the executed SQL must equal the sanctioned computation."""


def attest(receipt, computation):
    executed = " ".join(receipt.get("executed_sql", "").split())
    sanctioned = " ".join(computation.split())
    if executed != sanctioned:
        return {"ok": False, "reason": "the executed SQL differs from the sanctioned computation"}
    return {"ok": True}
