"""One march each: conquest as a route puzzle on a real map.

Each army makes one unbroken march through enemy land. Taking a territory uses up as many
armies as its number. Nobody can enter land that is already taken, not even your own armies.
The puzzle is to take the whole map. There are no armies to spare, so all marches end on 0.
"""

import sys

sys.setrecursionlimit(10_000)


class Search:
    """Finds routes that cover the map, one for each army.

    near: the neighbours of each territory. cost: its number, or 0 where an army starts.
    heads: for each army, where it is now and how many it has left.
    """

    def __init__(self, near, cost, heads, free=None, limit=2, max_nodes=200_000):
        self.near, self.cost = near, cost
        self.heads = [tuple(h) for h in heads]
        self.free = {t for t, c in enumerate(cost) if c} if free is None else set(free)
        self.steps = [[] for _ in heads]
        self.limit, self.max_nodes = limit, max_nodes
        self.found, self.nodes = [], 0

    def choices(self, army):
        at, left = self.heads[army]
        return [t for t in self.near[at] if t in self.free and self.cost[t] <= left]

    def hopeless(self):
        """Whether anyone can see that this can't work, without trying anything."""
        near, cost, free = self.near, self.cost, self.free
        moving = {at: left for at, left in self.heads if left}
        # An army that still has some left needs somewhere to go.
        if any(not self.choices(a) for a, (_, left) in enumerate(self.heads) if left):
            return True
        # Every separate piece of enemy land needs armies next to it that can pay for it all.
        seen = set()
        for t in free:
            if t in seen:
                continue
            piece, todo, price, purses = {t}, [t], 0, set()
            while todo:
                c = todo.pop()
                price += cost[c]
                for x in near[c]:
                    if x in free:
                        if x not in piece:
                            piece.add(x)
                            todo.append(x)
                    elif x in moving:
                        purses.add(x)
            seen |= piece
            if sum(moving[p] for p in purses) < price:
                return True
        # Land with one way in is where a march ends, and each army has only one end.
        ways = [sum(x in free or x in moving for x in near[t]) for t in free]
        return 0 in ways or ways.count(1) > len(moving)

    def run(self):
        self._go()
        return self.found

    def _go(self):
        self.nodes += 1
        if self.nodes > self.max_nodes:
            raise TimeoutError
        if not self.free:
            self.found.append([list(s) for s in self.steps])
            return
        if self.hopeless():
            return
        army = min((a for a, (_, left) in enumerate(self.heads) if left), key=lambda a: len(self.choices(a)))
        at, left = self.heads[army]
        for t in self.choices(army):
            self.free.discard(t)
            self.heads[army] = (t, left - self.cost[t])
            self.steps[army].append(t)
            self._go()
            self.steps[army].pop()
            self.heads[army] = (at, left)
            self.free.add(t)
            if len(self.found) >= self.limit:
                return
