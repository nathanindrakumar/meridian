"""Solves a puzzle the way a person reasons, and can say why each step is true.

It works on links between neighbours, anywhere on the map, and not only from the armies:
each link is yes, no or not known yet. If these steps solve a puzzle, nobody has to guess.
"""

COLORS = ["Blue", "Red", "Green", "Orange", "Pink", "Sky", "Brown", "Olive"]


class Contradiction(Exception):
    """Something that can't be; the message completes "then ..."."""


class Reasoner:
    def __init__(self, near, cost, heads, names, sums=6, suppose=3):
        self.near, self.cost, self.names = near, cost, names
        self.n = len(cost)
        self.size = {t: s for t, s in heads}
        self.army = {t: a for a, (t, _) in enumerate(heads)}
        self.edges = [(u, v) for u in range(self.n) for v in near[u] if u < v]
        self.at = [[] for _ in range(self.n)]
        for e, (u, v) in enumerate(self.edges):
            self.at[u].append(e)
            self.at[v].append(e)
        self.sums, self.suppose = sums, suppose  # How much a person is asked to picture.

    def other(self, e, t):
        u, v = self.edges[e]
        return v if u == t else u

    # ---- What the links so far add up to

    def chains(self, s):
        """Groups of linked territories: (group of each territory, list of groups)."""
        group, groups = [-1] * self.n, []
        for t in range(self.n):
            if group[t] >= 0:
                continue
            group[t], members, todo = len(groups), [t], [t]
            while todo:
                c = todo.pop()
                for e in self.at[c]:
                    if s[e] == 1 and group[self.other(e, c)] < 0:
                        x = self.other(e, c)
                        group[x] = len(groups)
                        members.append(x)
                        todo.append(x)
            groups.append(members)
        info = []
        for members in groups:
            starts = [t for t in members if t in self.army]
            if len(starts) > 1:
                raise Contradiction("two armies would be joined")
            links = sum(s[e] == 1 for t in members for e in self.at[t]) // 2
            if links >= len(members):
                raise Contradiction("a march would go round in a circle")
            start = starts[0] if starts else None
            spent = sum(self.cost[t] for t in members)
            info.append((members, start, spent, self.size[start] - spent if starts else None))
        return group, info

    def degree(self, s, t):
        return sum(s[e] == 1 for e in self.at[t]), [e for e in self.at[t] if s[e] == 0]

    def tip(self, s, members, start):
        """Where an army is now: the end of its chain that isn't its start."""
        if len(members) == 1:
            return start
        return next(t for t in members if t != start and self.degree(s, t)[0] == 1)

    # ---- Steps that need no thought: crossing out links that plainly can't be

    def tidy(self, s):
        group, info = self.chains(s)
        most = max([i[3] for i in info if i[3] is not None] + [0])
        for members, start, spent, left in info:
            if left is not None and left < 0:
                raise Contradiction(f"{COLORS[self.army[start]]} would run out too soon")
        changed = False
        for t in range(self.n):
            yes, maybe = self.degree(s, t)
            full = 1 if t in self.army else 2
            if yes > full:
                raise Contradiction(f"{self.names[t]} would have a branch")
            if yes == full and maybe:
                for e in maybe:
                    s[e] = -1
                changed = True
        for e, (u, v) in enumerate(self.edges):
            if s[e]:
                continue
            a, b = info[group[u]], info[group[v]]
            bad = group[u] == group[v] or (a[3] is not None and b[3] is not None)
            if not bad:
                if a[3] is None and b[3] is None:
                    bad = a[2] + b[2] > most
                else:
                    left, price = (a[3], b[2]) if a[3] is not None else (b[3], a[2])
                    bad = price > left
            if bad:
                s[e] = -1
                changed = True
        return changed

    # ---- Steps of reasoning. Each returns (rule, links that must be, places, reason).

    def name(self, s, members):
        return " and ".join(self.names[t] for t in members) if len(members) < 3 else \
            f"the march through {self.names[members[0]]}"

    def simple(self, s):
        group, info = self.chains(s)
        armies = len(self.army)
        ends = set()
        for members, start, spent, left in info:
            if start is not None:
                who = COLORS[self.army[start]]
                tip = self.tip(s, members, start)
                maybe = [e for e in self.at[tip] if s[e] == 0]
                if left == 0:
                    if tip != start:
                        ends.add(tip)
                    continue
                if not maybe:
                    raise Contradiction(f"{who} would be stuck with {left} left")
                if len(maybe) == 1:
                    x = self.other(maybe[0], tip)
                    return ("exit", maybe, [tip, x], f"{who} has {left} left, and only {self.names[x]} is open to it.")
            else:
                out = [(t, e) for t in members for e in self.at[t] if s[e] == 0]
                if not out:
                    raise Contradiction(f"{self.name(s, members)} would be cut off")
                if len(out) == 1:
                    t, e = out[0]
                    x = self.other(e, t)
                    if len(members) == 1:
                        why = f"{self.names[t]} has only one way in, from {self.names[x]}. So a march ends there."
                    else:
                        why = f"{self.name(s, members)} can only be reached through {self.names[x]}."
                    return ("way in", [e], [t, x], why)
        for t in range(self.n):
            if t not in self.army:
                yes, maybe = self.degree(s, t)
                if yes + len(maybe) == 1:
                    ends.add(t)
        if len(ends) > armies:
            raise Contradiction(f"there would be {len(ends)} dead ends for {armies} marches")
        if len(ends) == armies:
            for t in range(self.n):
                if t in self.army or t in ends:
                    continue
                yes, maybe = self.degree(s, t)
                if yes + len(maybe) < 2:
                    raise Contradiction(f"{self.names[t]} would be one dead end too many")
                if maybe and yes + len(maybe) == 2:
                    places = [self.other(e, t) for e in self.at[t] if s[e] >= 0]
                    known = ", ".join(self.names[x] for x in sorted(ends)[:-1]) + f" and {self.names[max(ends)]}"
                    return ("passes", maybe, [t, *places],
                            f"The marches end at {known}, so {self.names[t]} isn’t an end. It must link {self.names[places[0]]} and {self.names[places[1]]}.")
        return None

    def routes(self, s, start, info, group, cap):
        """Every way an army can spend exactly what it has left, or None if over the cap."""
        members, _, _, left = info
        found, looked = [], 0
        infos = self._infos

        def go(tip, left, used, links):
            nonlocal looked
            looked += 1
            if looked > cap * 6:
                return False
            if left == 0:
                found.append(links)
                return len(found) <= cap
            for e in self.at[tip]:
                if s[e]:
                    continue
                x = self.other(e, tip)
                g = group[x]
                other = infos[g]
                if g in used or other[3] is not None or other[2] > left:
                    continue
                yes, _ = self.degree(s, x)
                if yes > 1:
                    continue
                chain = other[0]
                far = x if len(chain) == 1 else next(t for t in chain if t != x and self.degree(s, t)[0] == 1)
                if not go(far, left - other[2], used | {g}, links + [e]):
                    return False
            return True

        return found if go(self.tip(s, members, start), left, {group[start]}, []) else None

    def exact(self, s, cap):
        """Uses that each army must end on exactly 0."""
        group, self._infos = self.chains(s)
        every = {}
        for info in self._infos:
            if info[1] is not None and info[3]:
                ways = self.routes(s, info[1], info, group, cap)
                if ways == []:
                    raise Contradiction(f"{COLORS[self.army[info[1]]]} couldn’t spend exactly {info[3]}")
                every[info[1]] = ways
        best = None
        for start, ways in every.items():
            if ways is None:
                continue
            info = self._infos[group[start]]
            who, left = COLORS[self.army[start]], info[3]
            common = set(ways[0]).intersection(*ways)
            if common and (best is None or len(ways) < best[0]):
                links = [e for e in ways[0] if e in common]
                through = []
                for e in links:
                    through += [t for t in self.edges[e] if t not in through]
                if len(ways) == 1:
                    why = f"{who} has only one way to spend exactly {left}."
                else:
                    u, v = self.edges[links[0]]
                    why = f"{who} has {len(ways)} ways to spend exactly {left}, and they all link {self.names[u]} and {self.names[v]}."
                best = len(ways), links, through, why
        if best:
            return ("sum", best[1], best[2], best[3], best[0])
        return None

    # ---- Putting it together

    def settle(self, s, cap, log=None, limit=99):
        steps = 0
        while True:
            while self.tidy(s):
                pass
            found = self.simple(s) or (self.exact(s, cap) if cap else None)
            if not found:
                return steps
            for e in found[1]:
                s[e] = 1
            steps += 1
            if log is not None:
                log.append({"rule": found[0], "links": [self.edges[e] for e in found[1]], "places": found[2], "why": found[3],
                            "cost": {"exit": 1, "way in": 1, "passes": 2}.get(found[0]) or 1 + found[4]})
            if steps >= limit:
                return steps

    def solve(self):
        """The steps that solve it, or None and how far it got."""
        s, log = [0] * len(self.edges), []
        while True:
            try:
                self.settle(s, self.sums, log)
            except Contradiction as problem:
                raise AssertionError(f"wrong puzzle: {problem}")
            if all(s):
                return log
            # Otherwise: try out one link in the head, and see it go wrong in a few steps.
            best = None
            for limit in range(1, self.suppose + 1):
                for e, (u, v) in enumerate(self.edges):
                    if s[e]:
                        continue
                    for guess in (1, -1):
                        trial = list(s)
                        trial[e] = guess
                        trail = []
                        try:
                            self.settle(trial, 2, trail, limit)
                            while self.tidy(trial):
                                pass
                            self.simple(trial)
                        except Contradiction as problem:
                            best = limit, e, -guess, str(problem), trail
                            break
                    if best:
                        break
                if best:
                    break
            if not best:
                return None
            limit, e, value, problem, trail = best
            s[e] = value
            u, v = (self.names[t] for t in self.edges[e])
            # Say what would follow on the way, so that the reason can be checked on the map.
            forced = [link for step in trail for link in step["links"]]
            follows = " and ".join(f"{self.names[a]}–{self.names[b]}" for a, b in forced)
            then = f"{follows} would have to link too, and then {problem}" if 0 < len(forced) <= 3 else problem
            why = f"If a march linked {u} and {v}, {then}. So none does." if value < 0 \
                else f"If no march linked {u} and {v}, {then}. So one does."
            log.append({"rule": "suppose", "links": [self.edges[e]] if value > 0 else [], "not": [self.edges[e]] if value < 0 else [],
                        "places": list(self.edges[e]), "why": why, "cost": 3 * limit})
