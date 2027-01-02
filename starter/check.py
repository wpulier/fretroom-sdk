"""What is wrong with a lesson. `python3 start.py check` runs this.

These are the rules of the page, in rhythm.js, harmony.js and pieces.js, and format.json says
what it knows. tools/lesson-cases.json holds the two together.
"""
import difflib
import json
import re
from functools import partial

NAMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
STRINGS = (("e", 4), ("B", 11), ("G", 7), ("D", 2), ("A", 9), ("E", 4))
STRING = re.compile(r"\s*([A-Ga-g][#b♯♭]?)?\s*\|(?:.*-|[\dxXhHpPbBr/\\~| ]+$)", re.ASCII)
LINE = re.compile(r"(\s*([A-Ga-g][#b♯♭]?)?\s*\|)([^\t]*?)\s*")
BENT_BACK = re.compile(r"([0-9]+[bB][0-9]+)(r[0-9]+)")
NOTE = re.compile(r"([hHpP]?)([0-9]+|[xX])")
MARK = re.compile(r"(r?)([whqes])(\.?)(t?)")
TICKS = {"w": 1920, "h": 960, "q": 480, "e": 240, "s": 120}
CHORD = re.compile(
    r"([A-G][#b♯♭]?)((?:maj|min|dim|aug|sus|add|m|M|°|ø|\+|[0-9]|[#b♯♭][0-9]|\(|\))*)"
    r"(?:/[A-G][#b♯♭]?)?"
)
PARTS = r"intro|verse|pre-?chorus|chorus|refrain|bridge|solo|outro"
HEADING = re.compile(rf"\s*((?:{PARTS})\b[^:]{{0,12}}):?\s*", re.IGNORECASE)
SHAPE = "Write six frets from the low E string, like x32010."
# What only the page writes.
HIDDEN = ("id", "variationOf", "play", "view", "layers", "guides", "labels")


def said(value):
    return f"“{value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)}”"


def one_of(values):
    return "Use one of: " + ", ".join(value or '""' for value in values) + "."


def count(n, thing):
    return f"{n} {thing}" if n == 1 else f"{n} {thing}s"


def text(value, by="\n"):
    """What stands in a file as text, or as a list of its lines or words."""
    if isinstance(value, list):
        return by.join("x" if part is None else str(part) for part in value)
    return str(value)


def written(value):
    parts = value if isinstance(value, list) else [value]
    return all(isinstance(part, str) for part in parts)


def frets_of(shape):
    """Six frets out of `x32010`, `x 3 2 0 1 0` or a list, or nothing."""
    if isinstance(shape, list):
        frets = shape
    else:
        shape = str(shape).strip()
        frets = re.split(r"[\s-]+", shape) if re.search(r"[\s-]", shape) else [*shape]
    frets = [None if str(f) in ("x", "X", "None") else str(f) for f in frets]
    fine = all(f is None or (re.fullmatch("[0-9]+", f) and int(f) <= 20) for f in frets)
    return [f and int(f) for f in frets] if len(frets) == 6 and fine else None


def ticks_in(meter):
    """How long a bar is. A quarter note has 480."""
    found = re.fullmatch(r"([0-9]{1,2})/(1|2|4|8|16)", str(meter))
    if not found or not int(found[1]):
        raise ValueError(f"{said(meter)} is not a meter. Write it like 4/4 or 6/8.")
    return int(found[1]) * 1920 // int(found[2])


def check_rhythm(rhythm, meter, columns):
    bar, marks = ticks_in(meter), []
    for mark in re.split(r"[\s|]+", rhythm.strip(" \t\r\n|")):
        found = MARK.fullmatch(mark)
        if not found:
            raise ValueError(
                f"{said(mark)} is not a length. Use w, h, q, e or s, with a dot or t after "
                "it and r before it."
            )
        rest, length, dot, three = found.groups()
        ticks = TICKS[length] * (3 if dot else 2) * (2 if three else 3) // 6
        marks.append((bool(rest), ticks))
    notes = sum(not rest for rest, _ in marks)
    if columns is not None and notes != columns:
        raise ValueError(
            f"The rhythm has {count(notes, 'mark')} for {count(columns, 'column')} of TAB."
        )
    now = 0
    for _, ticks in marks:
        if now % bar + ticks > bar:
            raise ValueError(
                f"Bar {now // bar + 1} does not add up. A note goes on over its end."
            )
        now += ticks


class Tab:
    """The columns of a TAB, and everything that is wrong with it."""

    def __init__(self, tab, guitar, frets):
        self.guitar, self.last = guitar, frets
        self.faults, self.columns = [], []
        lines = [
            (n, line)
            for n, line in enumerate(re.split(r"\r?\n", tab), 1)
            if STRING.match(line)
        ]
        if not lines:
            self.faults.append("The TAB has no line with a string. Write each like e|--5--|.")
            return
        if len(lines) % 6:
            self.faults.append(
                f"The TAB has {count(len(lines), 'line')} with a string. Every row needs "
                "six, high e first."
            )
            return
        for start in range(0, len(lines), 6):
            self.row(lines[start : start + 6])

    def row(self, lines):
        self.found = {}
        first = None
        for string, (n, line) in enumerate(lines, 1):
            match = LINE.fullmatch(line)
            if not match:
                self.faults.append(f"TAB line {n} is not a string. Write it like G|--5--|.")
                continue
            before, name, body = match.groups()
            self.name(n, string, name)
            bars = [i for i, sign in enumerate(body) if sign == "|"]
            if first is None:
                first = n, before, body, bars
            elif len(body) != len(first[2]):
                same = len(before) == len(first[1])
                has, had = (len(x) + (len(before) if same else 0) for x in (body, first[2]))
                where = "" if same else " after its first |"
                self.faults.append(
                    f"TAB line {n} has {has} characters{where} and line {first[0]} has {had}."
                )
            elif bars != first[3]:
                self.faults.append(
                    f"The bars of TAB line {n} do not end where those of line {first[0]} do."
                )
            self.string(n, string, len(before), body)
        self.together()

    def name(self, n, string, name):
        if not name:
            return
        pitch = NAMES[name[0].upper()] + {"#": 1, "♯": 1, "b": -1, "♭": -1}.get(name[1:], 0)
        ours, right = STRINGS[string - 1]
        if pitch % 12 != right:
            self.faults.append(
                f"TAB line {n} is {said(name)}, and string {string} is {ours}. The high e "
                "comes first."
            )

    def string(self, n, string, before, body):
        # The page lets such a bend down by itself.
        body = BENT_BACK.sub(lambda m: m[1] + "-" * len(m[2]), body)
        at, last = 0, False

        def fault(place, why):
            self.faults.append(f"TAB line {n}, column {before + place + 1}: {why}")

        while at < len(body):
            if body[at] in "- |":
                at, last = at + 1, False
                continue
            found = NOTE.match(body, at)
            if not found:
                return fault(at, f"{said(body[at])} does not mean anything here.")
            link, fret = found[1].lower(), found[2]
            if link and not last:
                return fault(
                    at, f"{said(found[0])} needs a note right before it, like 5{link}7."
                    if link == "h"
                    else f"{said(found[0])} needs a note right before it, like 7{link}5."
                )
            place, dead = found.start(2), fret in "xX"
            note = {"string": string, "fret": 0 if dead else int(fret), "link": link}
            note.update(dead=dead, says=found[0], fault=partial(fault, at))
            at, last = found.end(), True
            if not dead and note["fret"] > self.last:
                fault(place, self.beyond(fret))
            move = body[at : at + 1]
            if move and move in "bB/\\":
                to = re.compile("[0-9]+").match(body, at + 1)
                whole = fret + move
                if not to:
                    like = {"/": "5/7", "\\": "7\\5"}.get(move, f"{fret}b{note['fret'] + 2}")
                    return fault(
                        place, f"{said(whole)} needs the fret that it goes to, like {like}."
                    )
                at, whole = to.end(), whole + to[0]
                self.moved(partial(fault, place), whole, note, move, int(to[0]))
            while body[at : at + 1] == "~":
                at += 1
            self.found.setdefault(place, []).append(note)

    def beyond(self, fret):
        article = "An" if self.guitar[0] in "ae" else "A"
        return f"{article} {self.guitar} guitar has {self.last} frets here, not {fret}."

    def moved(self, fault, whole, note, move, to):
        """A bend or a slide, and where it goes."""
        fret = note["fret"]
        if not fret:
            what = "a muted string" if note["dead"] else "an open string"
            fault(f"{said(whole)} starts on {what}. Only a fretted note can slide or bend.")
        elif move in "bB":
            if to <= fret:
                fault(f"{said(whole)} does not go up. A bend goes up 1 or 2 frets.")
            elif to > fret + 2:
                fault(f"{said(whole)} goes up {to - fret} frets. A bend goes up 1 or 2.")
        elif to == fret:
            fault(f"{said(whole)} stays where it is.")
        elif (move == "/") != (to > fret):
            way, sign = ("up", "/") if to > fret else ("down", "\\")
            fault(f"{said(whole)} goes {way}. Write {fret}{sign}{to}.")
        elif not to:
            fault(f"{said(whole)} ends on an open string. A slide ends on a fret.")
        elif to > self.last:
            fault(self.beyond(to))

    def together(self):
        """Whatever has to do with more than one string."""
        before = []
        for place in sorted(self.found):
            notes = self.found[place]
            number = len(self.columns) + 1
            self.columns.append(notes)
            for note in notes:
                if not note["link"]:
                    continue
                from_ = next((n for n in before if n["string"] == note["string"]), None)
                up = note["link"] == "h"
                if not from_:
                    note["fault"](
                        f"{said(note['says'])} has to follow its note directly. Another "
                        "column is between them."
                    )
                elif note["dead"]:
                    pass
                elif note["fret"] <= from_["fret"] if up else note["fret"] >= from_["fret"]:
                    note["fault"](
                        f"{said(note['says'])} has to go {'up' if up else 'down'}, and the "
                        f"note before it is on fret {from_['fret']}."
                    )
            self.hand(number, sorted(n["fret"] for n in notes if n["fret"]), notes)
            before = notes

    def hand(self, number, frets, notes):
        if not frets:
            return
        if frets[-1] - frets[0] > 5:
            self.faults.append(
                f"In column {number} of the TAB, frets {frets[0]} and {frets[-1]} are too far "
                "apart for one hand."
            )
            return
        # One finger lies over the lowest fret, and one over neighbours on another one.
        by_fret = {}
        for note in notes:
            if note["fret"] > frets[0]:
                by_fret.setdefault(note["fret"], []).append(note["string"])
        fingers = 1
        for strings in by_fret.values():
            strings.sort()
            fingers += 1 + sum(b - a > 1 for a, b in zip(strings, strings[1:]))
        if fingers > 4:
            self.faults.append(f"Column {number} of the TAB needs {fingers} fingers at once.")


def is_chord(word):
    return CHORD.fullmatch(re.sub(r":[0-9.]+$", "", word)) is not None


def read_sheet(sheet):
    """The chords of a sheet in order, and what stands in brackets and is none."""
    chords, odd = [], []
    lines = [line.rstrip() for line in re.split(r"\r?\n", sheet.replace("\t", "    "))]

    def heading(line):
        found = re.fullmatch(r"\s*\[([^\]]+)\]\s*", line) or HEADING.fullmatch(line)
        return bool(found) and not is_chord(found[1])

    def bare(line):
        words = line.replace("|", " ").split()
        return any(map(is_chord, words)) and all(
            is_chord(w) or re.fullmatch(r"[-/.%]", w) for w in words
        )

    for line in lines:
        if heading(line):
            continue
        if "[" in line:
            for name in re.findall(r"\[([^\]]*)\]", line):
                (chords if is_chord(name) else odd).append(name)
        elif bare(line):
            chords += [word for word in re.split(r"[\s|]+", line) if is_chord(word)]
    return [plain(chord) for chord in chords], odd


def plain(name):
    return name.replace("♭", "b").replace("♯", "#")


def check_chords(names, bar, shapes, known, qualities):
    """Whether these chords fill their bars, and whether each has a shape."""
    at, before = 0, None

    def full():
        over = bar - at % bar
        if over != bar:
            raise ValueError(
                f"Bar {int(at // bar) + 1} does not add up. {before} leaves "
                f"{count(f'{over:g}', 'beat') if over != 1 else '1 beat'} over."
            )

    for word in names:
        name, _, length = word.partition(":")
        beats = bar
        if ":" in word:
            fine = re.fullmatch(r"[0-9]+(\.[0-9]+)?", length)
            beats = float(length) if fine else 0
            if beats <= 0 or beats % 0.5:
                raise ValueError(
                    f"{said(word)} is not a length. Write {name}:2 for two beats."
                )
        else:
            full()
        before, at = word, at + beats
    full()
    for name in dict.fromkeys(word.partition(":")[0] for word in names):
        root = re.match("[A-G][#b]?", name)
        if name in shapes or name in known or (root and name[root.end() :] in qualities):
            continue
        raise ValueError(
            f"There is no shape for {name} yet. Its six frets in “shapes” add it."
        )


def check_strokes(strum, meter):
    strokes = re.split(r"[\s|]+", strum.strip())
    for stroke in strokes:
        if not re.fullmatch("[DUdu-]", stroke):
            raise ValueError(
                f"{said(stroke)} is not a stroke. Use D for down, U for up and - for a rest."
            )
    bar = ticks_in(meter) // 240
    if len(strokes) != bar:
        raise ValueError(
            f"The strumming pattern has {count(len(strokes), 'eighth')}. A bar of {meter} "
            f"has {bar}."
        )
    if set(strokes) == {"-"}:
        raise ValueError("Give the strumming pattern at least one stroke.")


def check_picking(strings, frets):
    sounding = [6 - i for i, fret in enumerate(frets) if fret is not None]
    tokens = strings.upper().split()
    if len(tokens) > 64:
        raise ValueError(f"“strings” has {len(tokens)} eighth notes. It can have 64.")
    for token in tokens:
        if token == "-":
            continue
        found = re.fullmatch(r"([DU])?([1-6](?:\+?[1-6]){0,5})?", token)
        if not found:
            raise ValueError(
                f"{said(token)} in “strings” is not known. Use the numbers of strings, + for "
                "two at once, D or U to strum, and - to rest."
            )
        hit = [int(x) for x in found[2].replace("+", "")] if found[2] else sounding
        if len({*hit}) != len(hit):
            raise ValueError(f"{said(token)} has the same string twice.")
        if not hit:
            raise ValueError("Every string of “frets” is silent.")
        for string in hit:
            if string not in sounding:
                raise ValueError(
                    f"String {string} is silent in this chord. Change its fret."
                )
    if {*tokens} <= {"-"}:
        raise ValueError("“strings” needs at least one note.")


class Check:
    """What is wrong with a lesson, one line for each fault."""

    def __init__(self, known):
        self.known = known

    def lesson(self, lesson):
        fields = self.known["lesson"]
        yield from (f"“{x}” is missing." for x in ("name", "items") if x not in lesson)
        if not isinstance(lesson.get("name", ""), str):
            yield "“name” has to be text."
        for field in lesson:
            if field not in fields:
                yield self.unknown(field, fields, "lesson", ("name", "items"))
        ids = {}
        for n, item in enumerate(lesson.get("items", []), 1):
            where = f"piece {n}"
            if not isinstance(item, dict):
                yield f"{where}: This is not a piece. Write it like {{ \"play\": \"tab\", … }}."
                continue
            if isinstance(item.get("title"), str) and item["title"]:
                where += f" {said(item['title'])}"
            faults = [*self.piece(item)]
            key = item.get("id")
            if isinstance(key, str) and key in ids:
                faults.append(f"“id” is {said(key)}, like piece {ids[key]}. Each needs its own.")
            if isinstance(key, str):
                ids.setdefault(key, n)
            yield from (f"{where}: {fault}" for fault in faults)

    @staticmethod
    def unknown(field, known, what, takes):
        near = difflib.get_close_matches(field.lower(), known, 1, 0.7)
        if near:
            return f"{said(field)} is not known. Did you mean {said(near[0])}?"
        return f"{said(field)} is not known. A {what} takes: {', '.join(takes)}."

    def piece(self, item):
        plays, values = self.known["plays"], self.known["values"]
        play = item.get("play")
        if "play" not in item:
            yield f"“play” is missing. {one_of(plays)}"
        elif not isinstance(play, str) or play not in plays:
            yield f"{said(play)} is not a “play”. {one_of(plays)}"
        if not isinstance(play, str) or play not in plays:
            everything = {*self.known["common"]}.union(
                *(each["needs"] + each["takes"] for each in plays.values())
            )
            near = {field: self.unknown(field, sorted(everything), "", ()) for field in item}
            yield from (x for f, x in near.items() if f not in everything and "Did you" in x)
            return
        own = plays[play]["needs"] + plays[play]["takes"]
        yield from (f"“{x}” is missing." for x in plays[play]["needs"] if x not in item)
        for field, value in item.items():
            if field in own or field in self.known["common"]:
                yield from self.value(play, field, value)
            elif any(field in x["needs"] + x["takes"] for x in plays.values()):
                yield f"{said(field)} does nothing in a {said(play)}."
            else:
                told = [x for x in self.known["common"] if x not in HIDDEN]
                yield self.unknown(field, own + self.known["common"], said(play), own + told)
        if written(item.get("sheet", 0)):
            for odd in read_sheet(text(item["sheet"]))[1]:
                yield f"{said(odd)} in the sheet is not a chord, so nobody will see it."
        if any(field not in item for field in plays[play]["needs"]):
            return
        try:
            yield from getattr(self, play, lambda item: ())(item)
        except ValueError as fault:
            yield str(fault)

    def value(self, play, field, value):
        """What a single field can be."""
        allowed = self.known["values"].get(f"{field}.{play}", self.known["values"].get(field))
        kinds = {"thumb": bool, "ring": bool, "layers": dict, "guides": dict, "shapes": dict, "fingers": list}
        if field in ("title", "id", "variationOf"):
            if not isinstance(value, str):
                yield f"“{field}” has to be text."
        elif field in ("sheet", "notes", "tab"):
            if not written(value):
                yield f"“{field}” has to be text, or a list of lines."
        elif field == "bpm":
            number = isinstance(value, (int, float)) and not isinstance(value, bool)
            if not number or not 20 <= value <= 300:
                yield f"“bpm” is {said(value)}. Write a number from 20 to 300."
        elif field in kinds:
            if not isinstance(value, kinds[field]):
                what = {bool: "true or false", dict: "an object", list: "a list"}
                yield f"“{field}” has to be {what[kinds[field]]}."
            elif field == "guides":
                for key in self.known["guides"]:
                    if key in value and value[key] not in ("auto", "pin", "hide"):
                        yield f"Use auto, pin or hide for guides.{key}."
            elif field == "shapes":
                for name, shape in value.items():
                    if not frets_of(shape):
                        yield f"“shapes” has {said(shape)} for {name}. {SHAPE}"
        elif allowed:
            for one in value if field == "show" and isinstance(value, list) else [value]:
                if one not in allowed:
                    yield f"“{field}” is {said(one)}. {one_of(allowed)}"

    def tab(self, item):
        if not written(item["tab"]):
            return
        tab, meter = text(item["tab"]), item.get("meter", "4/4")
        guitar = "electric" if item.get("guitar") == "electric" else "acoustic"
        # Six strings that wait for the first note are a piece too.
        ticks_in(meter)
        lines = [x for x in tab.split("\n") if STRING.match(x)]
        waits = (lines or not tab.strip()) and len(lines) % 6 == 0
        if waits and not any(re.search(r"[0-9xX]", x) for x in lines):
            return
        read = Tab(tab, guitar, self.known["frets"][guitar])
        yield from read.faults
        rhythm = text(item.get("rhythm", ""), " ")
        if rhythm.strip():
            check_rhythm(rhythm, meter, None if read.faults else len(read.columns))

    def chords(self, item):
        if "chords" not in item and "sheet" not in item:
            raise ValueError("“chords” is missing. Write them there, or into a “sheet”.")
        meter = item.get("meter", "4/4")
        bar = ticks_in(meter)
        if bar % 240:
            raise ValueError("Chords go in eighths. Use a meter like 4/4, 3/4 or 6/8.")
        if "chords" in item:
            names = [x for x in re.split(r"[\s|,]+", plain(text(item["chords"], " "))) if x]
        else:
            names = read_sheet(text(item["sheet"]))[0]
        if not names:
            raise ValueError(
                "“chords” has none."
                if "chords" in item
                else "The sheet has no chords. Put them into the words, like [G]this."
            )
        if text(item.get("strum", ""), " ").strip():
            check_strokes(text(item["strum"], " "), meter)
        shapes = item.get("shapes")
        shapes = {plain(x) for x in shapes} if isinstance(shapes, dict) else {}
        qualities = self.known["values"]["quality"]
        check_chords(names, bar / 480, shapes, self.known["shapes"], qualities)
        return ()

    def picking(self, item):
        frets = frets_of(item["frets"])
        if not frets:
            raise ValueError(f"“frets” is {said(item['frets'])}. {SHAPE}")
        check_picking(text(item["strings"], " "), frets)
        return ()

    strum = pattern = picking

    def music(self, item):
        music = item["music"]
        kinds = {"note", "notes", "events", "tab", "chord", "progression", "scale", "textTab", "sheet"}
        if not isinstance(music, dict):
            yield "music needs an object."
            return
        parts = music.get("sections") if music.get("kind") == "song" else [{"music": music}]
        if not isinstance(parts, list) or not parts:
            yield "Supply one or more song sections."
            return
        for n, section in enumerate(parts, 1):
            p = section.get("music") if isinstance(section, dict) else None
            if not isinstance(p, dict) or not isinstance(p.get("kind"), str) or p["kind"] not in kinds:
                yield f"Section {n} needs a supported music kind."
                continue
            if p["kind"] in ("textTab", "sheet") and not (
                isinstance(p.get("text"), str) and p["text"].strip()
            ):
                yield f"Section {n} needs nonempty text."
            if p["kind"] in ("events", "tab"):
                events = p.get("events")
                if not isinstance(events, list) or not events or not all(isinstance(e, dict) for e in events):
                    yield f"Section {n} needs a list of events."
        for field in ("directions", "phrases"):
            rows = item.get(field, [])
            if not isinstance(rows, list) or any(not isinstance(r, dict) for r in rows):
                yield f"{field} needs a list of objects."

    def cues(self, item):
        cues = item["cues"]
        if isinstance(cues, dict):
            return
        if not isinstance(cues, list):
            raise ValueError("“cues” has to be a list.")
        if not cues:
            raise ValueError("“cues” needs at least one cue.")
        for n, cue in enumerate(cues, 1):
            at = cue.get("at") if isinstance(cue, dict) else None
            if not isinstance(at, (int, float)) or isinstance(at, bool):
                yield f"Cue {n} needs an “at” in milliseconds."
            elif n == 1 and at:
                yield "The first cue is at 0."

    def notes(self, item):
        if not isinstance(item["frets"], list) or not frets_of(item["frets"]):
            raise ValueError(f"“frets” is {said(item['frets'])}. Write a list of six frets.")
        return ()
