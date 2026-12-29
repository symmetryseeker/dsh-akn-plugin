"""Independent checks on puzzle geometry and successful move sequences."""
from collections import deque
from itertools import permutations


DIR = {"d": 1j, "r": 1, "u": -1j, "l": -1}


def setup(board):
    boxes = tuple(p for p, c in board.items() if c == "$")
    goals = tuple(p for p, c in board.items() if c == ".")
    player, = (p for p, c in board.items() if c == "@")
    assert len(boxes) == len(goals) == 4
    # Independent wall distances from boxes, not goals.
    dist = {}
    for b in boxes:
        d = {b: 0}
        queue = deque([b])
        while queue:
            p = queue.popleft()
            for step in DIR.values():
                if p + step in board and p + step not in d:
                    d[p + step] = d[p] + 1
                    queue.append(p + step)
        dist[b] = d
    w = min(sum(dist[b].get(t, float("inf")) for b, t in zip(boxes, perm)) for perm in permutations(goals))
    m = min(sum(abs((b-t).real) + abs((b-t).imag) for b, t in zip(boxes, perm)) for perm in permutations(goals))
    return player, set(boxes), set(goals), int(w > m)


def replay(board, start, path):
    player, initial, goals, _ = start
    boxes = initial.copy()
    for code in path:
        assert boxes != goals
        step = DIR[code.lower()]
        player += step
        assert player in board and code.isupper() == (player in boxes)
        if code.isupper():
            assert player + step in board and player + step not in boxes
            boxes.remove(player)
            boxes.add(player + step)
    assert boxes == goals
