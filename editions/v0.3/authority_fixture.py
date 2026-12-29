"""Offline rule-layer experiment from the v0.3 supplement.

An illustrative fixture, not multiplayer/physics/LLM/player validation.
No network, dependencies, files, or model calls. Python 3.10+.
"""
from dataclasses import dataclass, replace
import unittest


@dataclass(frozen=True)
class World:
    revision: int = 0
    courier: str = "village"
    player: str = "village"
    hunter: str = "bank"
    door_open: bool = False
    medicine_owner: str = "table"


@dataclass(frozen=True)
class Proposal:
    id: str
    revision: int
    actor: str
    action: str
    target: str = ""


@dataclass(frozen=True)
class Outcome:
    committed: bool
    code: str
    revision: int


class Authority:
    """Single-authority model for the fixture; no concurrent threads.

    Idempotency covers exact proposals, including failed ones. A retry of
    a different candidate must use a new ID. Commit and receipt recording
    are atomic in this synchronous model; real storage needs that guarantee.
    """
    def __init__(self, world: World = World()):
        self.world = world
        self.receipts: dict[str, tuple[Proposal, Outcome]] = {}
        self.commits: list[tuple[str, World]] = []

    def apply(self, p: Proposal) -> Outcome:
        if p.id in self.receipts:
            original, receipt = self.receipts[p.id]
            return receipt if p == original else Outcome(False, "id_conflict", self.world.revision)
        w = self.world
        if p.revision != w.revision:
            return self.record(p, Outcome(False, "stale", w.revision))
        if p.actor not in {"courier", "player"}:
            return self.record(p, Outcome(False, "invalid_actor", w.revision))
        candidate, code = self.evaluate(w, p)
        if candidate is None:
            return self.record(p, Outcome(False, code, w.revision))
        self.world = replace(candidate, revision=w.revision + 1)
        self.commits.append((p.id, self.world))
        return self.record(p, Outcome(True, "ok", self.world.revision))

    def record(self, p: Proposal, r: Outcome) -> Outcome:
        self.receipts[p.id] = (p, r)
        return r

    @staticmethod
    def evaluate(w: World, p: Proposal) -> tuple[World | None, str]:
        location = getattr(w, p.actor)
        if p.action == "take":
            if location == "village" and w.medicine_owner == "table" and p.target == "medicine":
                return replace(w, medicine_owner=p.actor), "ok"
            return None, "unavailable"
        if p.action == "move":
            edge = frozenset({location, p.target})
            direct = frozenset({"village", "bank"})
            via = {frozenset({"village", "path"}), frozenset({"path", "bank"})}
            if edge == direct and not w.door_open:
                return None, "blocked"
            if edge not in via and edge != direct:
                return None, "not_adjacent"
            return replace(w, **{p.actor: p.target}), "ok"
        if p.action == "give":
            if w.medicine_owner != p.actor or location != w.hunter or p.target != "hunter":
                return None, "give_precondition"
            return replace(w, medicine_owner="hunter"), "ok"
        return None, "invalid_action"


def successful_route(a: Authority) -> tuple[Proposal, Outcome]:
    candidates = [
        Proposal("take1", 0, "courier", "take", "medicine"),
        Proposal("move1", 1, "courier", "move", "path"),
        Proposal("move2", 2, "courier", "move", "bank"),
        Proposal("give1", 3, "courier", "give", "hunter"),
    ]
    for p in candidates:
        r = a.apply(p)
        if not r.committed:
            raise AssertionError((p, r))
    return candidates[-1], r


class Fixture(unittest.TestCase):
    def test_T1_closed_door(self):
        a = Authority()
        self.assertEqual(a.apply(Proposal("bad-path", 0, "courier", "move", "bank")),
                         Outcome(False, "blocked", 0))
        self.assertEqual(a.world, World())
        self.assertEqual(a.commits, [])

    def test_T2_replan(self):
        a = Authority()
        blocked = a.apply(Proposal("bad-path", 0, "courier", "move", "bank"))
        self.assertEqual(blocked.code, "blocked")
        _, r = successful_route(a)
        self.assertTrue(r.committed)
        self.assertEqual(a.world.medicine_owner, "hunter")
        self.assertEqual(a.world.courier, "bank")
        self.assertEqual(a.world.revision, 4)
        self.assertEqual(len(a.commits), 4)

    def test_T3_exact_duplicate(self):
        a = Authority()
        p, first = successful_route(a)
        original = a.world
        self.assertEqual(a.apply(p), first)
        self.assertEqual(a.world, original)
        self.assertEqual(len(a.commits), 4)
        self.assertEqual(a.apply(replace(p, target="other")).code, "id_conflict")
        self.assertEqual(a.world, original)

    def test_T4_stale_plan(self):
        a = Authority()
        a.apply(Proposal("take1", 0, "courier", "take", "medicine"))
        original = a.world
        self.assertEqual(a.apply(Proposal("late", 0, "courier", "move", "path")).code, "stale")
        self.assertEqual(a.world, original)

    def test_T5_competing_claim(self):
        a = Authority()
        a.apply(Proposal("player-takes", 0, "player", "take", "medicine"))
        self.assertEqual(a.apply(Proposal("courier-takes", 1, "courier", "take", "medicine")).code, "unavailable")
        self.assertTrue(a.apply(Proposal("move1", 1, "courier", "move", "path")).committed)
        self.assertTrue(a.apply(Proposal("move2", 2, "courier", "move", "bank")).committed)
        self.assertEqual(a.apply(Proposal("give1", 3, "courier", "give", "hunter")).code, "give_precondition")
        self.assertEqual(a.world.medicine_owner, "player")
        self.assertEqual(a.world.revision, 3)

    def test_T6_replay(self):
        a, b = Authority(), Authority()
        for authority in (a, b):
            authority.apply(Proposal("bad-path", 0, "courier", "move", "bank"))
            successful_route(authority)
        self.assertEqual(a.world, b.world)
        self.assertEqual(a.commits, b.commits)
        self.assertEqual(a.receipts, b.receipts)


if __name__ == "__main__":
    unittest.main(verbosity=2)
