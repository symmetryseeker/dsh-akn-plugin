"""Deterministic intent receiver. The selectors see only the service, text and causal prefix."""
from collections import Counter
from fractions import Fraction
from math import prod
from prepare import require

RULES = ["none", "system", "user", "overlap", "diagnostic", "short-system", "uncertain-diagnostic"]
TRIGGER = 4


def features(words):
    return [(w,) for w in words] + list(zip(words, words[1:]))


def past(turns, i):
    # Recent to old. Never include the current turn or a reference annotation.
    return [(j, turns[j][0], turns[j][1]) for j in range(i-1, max(-1,i-7), -1)]


class Receiver:
    def __init__(self, labels):
        self.labels = labels
        self.counts = Counter()
        self.tables = {(s,y,r): Counter() for s in labels for y in labels[s] for r in ("now","SYSTEM","USER")}
        self.vocab = {(s,r): set() for s in labels for r in ("now","SYSTEM","USER")}

    def fit(self, pools):
        for pool in pools:
            for _, turns, frames in pool:
                for i, s, ref in frames:
                    y = ref["state"]["active_intent"]
                    require(y in self.labels[s], "Unknown fit label")
                    self.counts[s,y] += 1
                    observed = {"now": turns[i][1]}
                    for _, role, text in past(turns,i):
                        observed.setdefault(role, text)
                    for role, text in observed.items():
                        self.tables[s,y,role].update(features(text))
        self.total = {}
        for (s,y,r), table in self.tables.items():
            self.vocab[s,r].update(table)
            self.total[s,y,r] = sum(table.values())
        return self

    def scores(self, s, r, words, prior):
        vocab = self.vocab[s,r]
        bag = [k for k in features(words) if k in vocab]
        scores = {}
        for y in self.labels[s]:
            table = self.tables[s,y,r]
            base = self.counts[s,y]+1 if prior else 1
            scores[y] = Fraction(base * prod(table[k]+1 for k in bag),
                                 (self.total[s,y,r]+len(vocab))**len(bag))
        return scores

    @staticmethod
    def margin(scores):
        first, second = sorted(scores.values(), reverse=True)[:2]
        return first/second

    def choose(self, s, turns, i):
        words = turns[i][1]
        now = self.scores(s, "now", words, True)
        uncertain = self.margin(now) < TRIGGER
        memory = past(turns,i)
        system = next((m for m in memory if m[1]=="SYSTEM"), None)
        user = next((m for m in memory if m[1]=="USER"), None)
        def overlap(m):
            both = set(words).union(m[2])
            return Fraction(len(set(words).intersection(m[2])), max(1,len(both)))
        similar = max(memory, key=overlap, default=None)
        def evidence(m):
            return self.margin(self.scores(s,m[1],m[2],False))
        top = max(memory, key=evidence, default=None)
        selected = dict(zip(RULES, (None, system, user, similar, top,
                                     system if len(words) <= 4 else None, top if uncertain else None), strict=True))
        return now, selected, top if uncertain else None

    def predict(self, s, now, card):
        if card is None:
            scores = now
        else:
            _, role, text = card
            likelihood = self.scores(s, role, text, False)
            scores = {y: now[y]*likelihood[y] for y in self.labels[s]}
        return max(sorted(scores), key=scores.get)


def differs(pull, offer):
    return offer is not None and (pull is None or offer[1:] != pull[1:])
