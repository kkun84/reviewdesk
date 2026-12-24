#!/usr/bin/env python3
"""Reviewdeskの結果ファイルを検証、保存、読み取り、返信するスクリプト。

Node.jsが無い環境で動かすための、Python 3.8以降の標準ライブラリだけを使う実装である。
基準はsrc/のTypeScriptの実装で、scripts/runtimes-contract.test.tsが、同じ入力に同じ結果を返すことを確かめる。
失敗は例外にせず、OkとErrの値で返す。ファイルを読み書きするのは、ファイルの節から後の関数だけである。
"""

import functools
import json
import math
import os
import re
import stat
import sys
import time
from decimal import Decimal
from typing import NamedTuple
from urllib.parse import quote, unquote_to_bytes

VERSION = "__REVIEWDESK_VERSION__"


# 結果の値


class Ok(NamedTuple):
    value: object


class Err(NamedTuple):
    error: object


def steps(function):
    """yieldしたErrで打ち切り、Okの中身を受け取って続ける関数にする。"""

    @functools.wraps(function)
    def run(*args):
        generator = function(*args)
        try:
            step = next(generator)
            while isinstance(step, Ok):
                step = generator.send(step.value)
            generator.close()
            return step
        except StopIteration as stop:
            return Ok(stop.value)

    return run


def map_ok(result, change):
    return Ok(change(result.value)) if isinstance(result, Ok) else result


def separate(results):
    values = [result.value for result in results if isinstance(result, Ok)]
    errors = [result.error for result in results if isinstance(result, Err)]
    return values, errors


def collect(results):
    values, errors = separate(results)
    return Err(errors) if errors else Ok(values)


def first_failure(results):
    values, errors = separate(results)
    return Err(errors[0]) if errors else Ok(values)


def flat(lists):
    return [item for items in lists for item in items]


def unique(items):
    return list(dict.fromkeys(items))


def fail(path, expected):
    return Err("{}: {}".format(path, expected))


# 文字列と数。JavaScriptと同じ、UTF-16のコード単位の長さと順序、数の書き方にそろえる

JS_SPACES = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
LINE_BREAK = re.compile(r"\r\n|\r|\n")
NOT_UTF8 = "UTF-8として読めないバイト列があります"
MAX_EXACT_INTEGER = 2**53


def utf16_length(text):
    return len(text) if text.isascii() else len(text.encode("utf-16-le", "surrogatepass")) // 2


def utf16_key(text):
    return text.encode("utf-16-be", "surrogatepass")


def utf16_sorted(texts):
    return sorted(texts, key=utf16_key)


def split_lines(text):
    return LINE_BREAK.split(text)


def decode_text(data):
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return Err(NOT_UTF8)
    return Ok(text[1:] if text.startswith("\ufeff") else text)


def to_number(text):
    value = float(text)
    return int(value) if value.is_integer() and abs(value) <= MAX_EXACT_INTEGER else value


def number_text(value):
    if isinstance(value, int):
        return str(value)
    if not math.isfinite(value):
        return "null"
    sign, digit_list, exponent = Decimal(repr(value)).as_tuple()
    all_digits = "".join(map(str, digit_list))
    digits = all_digits.rstrip("0") or "0"
    point = len(all_digits) + exponent
    if len(digits) <= point <= 21:
        body = digits.ljust(point, "0")
    elif 0 < point <= 21:
        body = digits[:point] + "." + digits[point:]
    elif -6 < point <= 0:
        body = "0." + "0" * -point + digits
    else:
        fraction = "." + digits[1:] if len(digits) > 1 else ""
        body = "{}{}e{}{}".format(digits[0], fraction, "+" if point > 0 else "-", abs(point - 1))
    return "-" + body if sign else body


# JSONの読み書き

ARRAY_INDEX = re.compile(r"(?:0|[1-9][0-9]*)\Z")
LONE_SURROGATE = re.compile("[\ud800-\udfff]")
MISSING = object()


def is_array_index(key):
    return ARRAY_INDEX.match(key) is not None and int(key) < 2**32 - 1


def json_object(pairs):
    found = dict(pairs)
    indexes = sorted((key for key in found if is_array_index(key)), key=int)
    if not indexes:
        return found
    ordered = {key: found[key] for key in indexes}
    ordered.update(found)
    return ordered


def refuse_constant(name):
    raise ValueError(name)


def parse_json(text, path):
    try:
        return Ok(
            json.loads(
                text,
                parse_int=to_number,
                parse_float=to_number,
                parse_constant=refuse_constant,
                object_pairs_hook=json_object,
            )
        )
    except (ValueError, RecursionError) as error:
        return fail(path, "JSONとして読めません({})".format(error))


def json_string(text):
    escaped = json.dumps(text, ensure_ascii=False)
    return LONE_SURROGATE.sub(lambda found: "\\u{:04x}".format(ord(found.group())), escaped)


def json_text(value, indent=""):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return json_string(value)
    if isinstance(value, (int, float)):
        return number_text(value)
    inner = indent + "  "
    if isinstance(value, dict):
        items = ["{}{}: {}".format(inner, json_string(key), json_text(item, inner)) for key, item in value.items()]
        opening, closing = "{", "}"
    else:
        items = [inner + json_text(item, inner) for item in value]
        opening, closing = "[", "]"
    return "{}\n{}\n{}{}".format(opening, ",\n".join(items), indent, closing) if items else opening + closing


def defined(**fields):
    return {key: value for key, value in fields.items() if value is not None}


def field(json_value, key):
    return json_value.get(key, MISSING)


def mismatch(value, path, expected, otherwise=None):
    if value is MISSING:
        return fail(path, "この項目がありません({}が要ります)".format(expected))
    return fail(path, otherwise or expected + "ではありません")


def as_object(value, path):
    return Ok(value) if isinstance(value, dict) else mismatch(value, path, "オブジェクト")


def as_array(value, path):
    return Ok(value) if isinstance(value, list) else mismatch(value, path, "配列")


def as_string(value, path):
    return Ok(value) if isinstance(value, str) else mismatch(value, path, "文字列")


@steps
def non_empty_string(value, path):
    text = yield as_string(value, path)
    return text if text != "" else (yield fail(path, "空の文字列です"))


def as_boolean(value, path):
    return Ok(value) if isinstance(value, bool) else mismatch(value, path, "真偽値")


def is_integer(value, minimum):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return (isinstance(value, int) or value.is_integer()) and value >= minimum


def positive_integer(value, path):
    return Ok(value) if is_integer(value, 1) else mismatch(value, path, "1以上の整数")


def as_index(value, path):
    return Ok(value) if is_integer(value, 0) else mismatch(value, path, "0以上の整数")


def optional(value, read, *args):
    return Ok(None) if value is MISSING else read(value, *args)


def one_of(value, choices, path):
    if isinstance(value, str) and value in choices:
        return Ok(value)
    otherwise = "、".join(choices) + ("ではありません" if len(choices) == 1 else "のどれでもありません")
    return mismatch(value, path, "か".join(choices), otherwise)


@steps
def array_of(value, path, read, *args):
    items = yield as_array(value, path)
    found = []
    for at, item in enumerate(items):
        found.append((yield read(item, "{}[{}]".format(path, at), *args)))
    return found


@steps
def single(value, path):
    items = yield as_array(value, path)
    return items[0] if len(items) == 1 else (yield fail(path, "要素が1つではありません"))


def only_keys(json_value, allowed, path):
    unexpected = [key for key in json_value if key not in allowed]
    return fail(path, "知らない項目があります({})".format("、".join(unexpected))) if unexpected else Ok(None)


# 日時

UTC_DATE_TIME = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?Z\Z")
UTC_DATE_TIME_EXPECTED = "UTCの日時(2026-12-13T07:35:03.000Zの形)ではありません"
MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
DAY_SECONDS = 86400


def days_in_month(year, month):
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    return 29 if month == 2 and leap else MONTH_DAYS[month - 1]


def days_from_epoch(year, month, day):
    shifted = year if month > 2 else year - 1
    era = shifted // 400
    year_of_era = shifted - era * 400
    day_of_year = (153 * ((month + 9) % 12) + 2) // 5 + day - 1
    return era * 146097 + year_of_era * 365 + year_of_era // 4 - year_of_era // 100 + day_of_year - 719468


def civil_from_days(days):
    shifted = days + 719468
    era = shifted // 146097
    day_of_era = shifted - era * 146097
    year_of_era = (day_of_era - day_of_era // 1460 + day_of_era // 36524 - day_of_era // 146096) // 365
    day_of_year = day_of_era - (365 * year_of_era + year_of_era // 4 - year_of_era // 100)
    month_index = (5 * day_of_year + 2) // 153
    month = month_index + 3 if month_index < 10 else month_index - 9
    return year_of_era + era * 400 + (1 if month <= 2 else 0), month, day_of_year - (153 * month_index + 2) // 5 + 1


def utc_millis(text):
    """UTCの日時をエポックからのミリ秒にする。形か暦の日付が正しくなければNoneを返す。"""
    found = UTC_DATE_TIME.match(text)
    if found is None:
        return None
    year, month, day, hour, minute, second = (int(part) for part in found.groups()[:6])
    if not 1 <= month <= 12 or not 1 <= day <= days_in_month(year, month):
        return None
    if hour > 23 or minute > 59 or second > 59:
        return None
    seconds = days_from_epoch(year, month, day) * DAY_SECONDS + hour * 3600 + minute * 60 + second
    return seconds * 1000 + int((found.group(7) or "").ljust(3, "0")[:3])


def iso_text(millis):
    days, rest = divmod(millis, DAY_SECONDS * 1000)
    seconds, fraction = divmod(rest, 1000)
    return "{:04d}-{:02d}-{:02d}T{:02d}:{:02d}:{:02d}.{:03d}Z".format(
        *civil_from_days(days), seconds // 3600, seconds // 60 % 60, seconds % 60, fraction
    )


@steps
def utc_date_time(value, path):
    text = yield as_string(value, path)
    return text if utc_millis(text) is not None else (yield fail(path, UTC_DATE_TIME_EXPECTED))


# パスとURI

SCHEME = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*:")
PATH_ROOT = re.compile(r"//(?=[^/]+/[^/])|/|[A-Za-z]:/")
SHARED_FOLDER = re.compile(r"//[^/]+/[^/]")
URI_CHARACTERS = "[!-~\u00a1-\U0010ffff]"
ABSOLUTE_URI = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*:" + URI_CHARACTERS + r"+\Z")
HTTP_URI = re.compile(r"[Hh][Tt][Tt][Pp][Ss]?://(?![/?#])" + URI_CHARACTERS + r"+\Z")
USER_OUTSIDE_SSH = re.compile(r"\A((?!(?:[a-z0-9+.-]*\+)?ssh:)[a-z][a-z0-9+.-]*://)[^/?#]*@", re.IGNORECASE)
PASSWORD = re.compile(r"\A([a-z][a-z0-9+.-]*://[^/?#:@]*):[^/?#]*@", re.IGNORECASE)
LOCAL_FOLDERS = re.compile(r"\A(?:file:|(?=[a-z]:[\\/]))(?:[^\\/]*[\\/])+(?=[^\\/])", re.IGNORECASE)
BROKEN_PERCENT = re.compile(r"%(?![0-9A-Fa-f]{2})")


def is_safe_relative_path(path):
    if "\\" in path or SCHEME.match(path):
        return False
    return all(segment not in ("", ".", "..") for segment in path.split("/"))


def is_absolute_path(path):
    root = PATH_ROOT.match(path)
    return root is not None and is_safe_relative_path(path[root.end() :])


def is_workspace_path(path):
    return path == "" or is_safe_relative_path(path)


def normalize_path(path):
    unified = path.replace("\\", "/")
    body = "/".join(segment for segment in unified.split("/") if segment not in ("", "."))
    if SHARED_FOLDER.match(unified):
        return "//" + body
    return "/" + body if unified.startswith("/") else body


def join_path(*parts):
    named = [part for part in parts if part != ""]
    joined = re.sub("/{2,}", "/", "/".join(named))
    return "/" + joined if named and SHARED_FOLDER.match(named[0]) else joined


def is_within(path, folder):
    return folder == "" or path == folder or path.startswith(folder + "/")


def is_absolute_uri(text):
    return ABSOLUTE_URI.match(text) is not None


def is_http_uri(text):
    return HTTP_URI.match(text) is not None


def public_uri(uri):
    """認証情報と、手元のフォルダの絶対パスを除く。"""
    return LOCAL_FOLDERS.sub("file:///", PASSWORD.sub(r"\1@", USER_OUTSIDE_SSH.sub(r"\1", uri)))


def path_to_uri(path):
    return "./" if path == "" else "/".join(quote(segment, safe="!*'()") for segment in path.split("/"))


def folder_uri(path):
    return "./" if path == "" else path_to_uri(path) + "/"


def decode_segment(segment):
    if BROKEN_PERCENT.search(segment):
        return Err(segment)
    try:
        return Ok(unquote_to_bytes(segment).decode("utf-8"))
    except UnicodeError:
        return Err(segment)


def uri_to_path(uri, path):
    if uri == "./":
        return Ok("")
    if "%" not in uri:
        return Ok(uri)
    segments = collect([decode_segment(segment) for segment in uri.split("/")])
    return (
        Ok("/".join(segments.value))
        if isinstance(segments, Ok)
        else fail(path, "パーセントエンコードを戻せません({})".format(uri))
    )


# 識別子

GUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\Z")
UUID_V4 = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z")
GUID_EXPECTED = "小文字の16進数のUUID(8-4-4-4-12の形式)ではありません"
UUID_V4_EXPECTED = "小文字の16進数のUUID v4(8-4-4-4-12の形式で、3つ目のグループが4で始まるもの)ではありません"


def uuid_from_bytes(data):
    marked = bytearray(data)
    marked[6] = marked[6] & 0x0F | 0x40
    marked[8] = marked[8] & 0x3F | 0x80
    text = marked.hex()
    return "-".join([text[:8], text[8:12], text[12:16], text[16:20], text[20:]])


# 行と範囲


class Region(NamedTuple):
    start_line: object
    start_column: object = None
    end_line: object = None
    end_column: object = None


class Span(NamedTuple):
    start_line: object
    end_line: object


class Fix(NamedTuple):
    description: str
    lines: list


class Replacement(NamedTuple):
    region: Region
    inserted: str


def line_span(region):
    end = region.start_line if region.end_line is None else region.end_line
    return Span(region.start_line, end - 1 if end > region.start_line and region.end_column == 1 else end)


def line_ranges(lines):
    ranges = []
    for line in lines:
        if ranges and ranges[-1].end_line + 1 == line:
            ranges[-1] = Span(ranges[-1].start_line, line)
        else:
            ranges.append(Span(line, line))
    return ranges


def lines_outside(span, lines):
    gaps = []
    following = span.start_line
    for line in lines:
        if line < following:
            continue
        if line > span.end_line:
            break
        if line > following:
            gaps.append(Span(following, line - 1))
        following = line + 1
    return gaps if following > span.end_line else gaps + [Span(following, span.end_line)]


def describe_ranges(ranges):
    return "、".join(
        number_text(start) if start == end else "{}〜{}".format(number_text(start), number_text(end))
        for start, end in ranges
    )


@functools.lru_cache(maxsize=256)
def line_lengths(text):
    """各行の、改行を除いた長さを返す。"""
    return [utf16_length(line) for line in split_lines(text)]


def item_at(items, at):
    return items[int(at)] if 0 <= at < len(items) else None


def is_inside(text, region):
    lengths = line_lengths(text)
    last_line = region.start_line if region.end_line is None else region.end_line
    first = item_at(lengths, region.start_line - 1)
    last = item_at(lengths, last_line - 1)
    if first is None or last is None:
        return False
    start = 1 if region.start_column is None else region.start_column
    end = last + 1 if region.end_column is None else region.end_column
    if start - 1 > first or end - 1 > last:
        return False
    return (region.start_line, start) <= (last_line, end)


def line_break_of(text):
    found = LINE_BREAK.search(text)
    return found.group() if found else "\n"


def whole_lines(span):
    return Region(span.start_line) if span.start_line == span.end_line else Region(span.start_line, None, span.end_line)


def deletion(text, span):
    lengths = line_lengths(text)
    if span.end_line < len(lengths):
        return Region(span.start_line, 1, span.end_line + 1, 1)
    previous = item_at(lengths, span.start_line - 2)
    last = item_at(lengths, span.end_line - 1)
    if previous is None or last is None:
        return whole_lines(span)
    return Region(span.start_line - 1, previous + 1, span.end_line, last + 1)


def replace_lines(text, span, lines):
    if not lines:
        return Replacement(deletion(text, span), "")
    return Replacement(whole_lines(span), line_break_of(text).join(lines))


def lines_of_replacement(text, span, replacement):
    """置き換えが行の丸ごとの置き換えなら、置き換えた後の行を返す。"""
    if replacement == replace_lines(text, span, []):
        return []
    lines = replacement.inserted.split(line_break_of(text))
    if any(LINE_BREAK.search(line) for line in lines):
        return None
    return lines if replace_lines(text, span, lines).region == replacement.region else None


# 統一diff

HUNK_HEADER = re.compile(r"@@ -([0-9]+)(?:,([0-9]+))? \+([0-9]+)(?:,([0-9]+))? @@")
LINK_OR_SUBMODULE = re.compile(r"(?:(?:new|deleted) file mode|index \S+) (?:120000|160000)\Z")
OCTAL = re.compile(r"[0-7]{3}")
ESCAPES = {"a": 7, "b": 8, "t": 9, "n": 10, "v": 11, "f": 12, "r": 13, '"': 34, "\\": 92}
KEYWORD = re.compile(r"\$([A-Za-z]+):[^$]*\$")
MOVES = {"+": (0, 1), "-": (1, 0), " ": (1, 1), "\\": (0, 0)}
NO_HEADER = object()


def unquote_path(quoted, path):
    data = bytearray()
    at = 1
    while at < len(quoted):
        char = quoted[at]
        if char == '"':
            if at != len(quoted) - 1:
                return fail(path, "引用符の後に文字があります")
            text = decode_text(bytes(data))
            return text if isinstance(text, Ok) else fail(path, text.error)
        if char != "\\":
            data += char.encode("utf-8")
            at += 1
            continue
        octal = OCTAL.match(quoted, at + 1)
        escaped = ESCAPES.get(quoted[at + 1 : at + 2])
        if octal is not None:
            data.append(int(octal.group(), 8) & 0xFF)
            at += 4
        elif escaped is None:
            return fail(path, "読めないエスケープです({})".format(quoted[at : at + 2]))
        else:
            data.append(escaped)
            at += 2
    return fail(path, "引用符が閉じていません")


@steps
def patch_path(header, path, side):
    rest = header[len("--- ") :]
    if rest.startswith('"'):
        text = yield unquote_path(rest[: rest.rfind('"') + 1], path)
    else:
        text = rest.split("\t", 1)[0]
    if text == "/dev/null":
        return None
    normalized = normalize_path(text)
    if not is_safe_relative_path(normalized):
        yield fail(path, "{}のファイルが、状態のフォルダからの相対パスではありません({})".format(side, text))
    return normalized


def hunk_count(text):
    return 1 if text is None else to_number(text)


class Block(NamedTuple):
    start: object
    lines: list


class Hunk(NamedTuple):
    before: Block
    after: Block
    added: list
    next: int
    complete: bool


def read_hunk(lines, start, header):
    before_count, after_count = hunk_count(header.group(2)), hunk_count(header.group(4))
    before = Block(to_number(header.group(1)), [])
    after = Block(to_number(header.group(3)), [])
    added = []
    at = start
    while len(before.lines) < before_count or len(after.lines) < after_count:
        move = MOVES.get(lines[at][:1] or " ") if at < len(lines) else None
        if move is None or len(before.lines) + move[0] > before_count or len(after.lines) + move[1] > after_count:
            return Hunk(before, after, added, at, False)
        if move == MOVES["+"]:
            added.append(after.start + len(after.lines))
        for block, moved in zip((before, after), move):
            if moved:
                block.lines.append(lines[at][1:])
        at += 1
    return Hunk(before, after, added, at, True)


class PatchedFile(NamedTuple):
    before: object
    after: object
    blocks: dict


class Patch(NamedTuple):
    changed: dict
    files: list


def parse_patch(text):
    """変更後のファイルごとの足した行の番号と、差分に出たテキストファイルを返す。"""
    lines = re.split(r"\r?\n", re.sub(r"\r?\n\Z", "", text))
    changed = {}
    files = []
    errors = []
    file = NO_HEADER
    at = 0
    while at < len(lines):
        following = lines[at + 1] if at + 1 < len(lines) else ""
        if lines[at].startswith("--- ") and following.startswith("+++ "):
            pair, failures = separate(
                [
                    patch_path(lines[at], "{}行目".format(at + 1), "変更前"),
                    patch_path(following, "{}行目".format(at + 2), "変更後"),
                ]
            )
            errors += failures
            file = None if failures else PatchedFile(pair[0], pair[1], {side: [] for side in SIDES})
            is_link = any(LINK_OR_SUBMODULE.match(line) for line in lines[max(0, at - 2) : at])
            if not failures and not is_link and pair != [None, None]:
                files.append(file)
            at += 2
            continue
        header = HUNK_HEADER.match(lines[at])
        if header is None:
            at += 1
            continue
        hunk = read_hunk(lines, at + 1, header)
        where = "{}行目".format(at + 1)
        if not hunk.complete:
            errors.append(
                where + ": ハンクの行数がヘッダーの指定より少ないか、+、-、空白以外で始まる行が含まれています"
            )
        elif file is NO_HEADER:
            errors.append(where + ": ハンクの前に、---と+++の行がありません")
        elif file is not None:
            file.blocks["before"].append(hunk.before)
            file.blocks["after"].append(hunk.after)
            if file.after is not None and hunk.added:
                changed.setdefault(file.after, set()).update(hunk.added)
        at = hunk.next
    return Err(errors) if errors else Ok(Patch({path: sorted(found) for path, found in changed.items()}, files))


def comparable(line):
    return KEYWORD.sub(r"$\1$", line[1:] if line.startswith("\ufeff") else line)


def differing_line(blocks, text):
    lines = re.split(r"\r?\n", text)
    for block in blocks:
        for offset, line in enumerate(block.lines):
            number = block.start + offset
            if not 1 <= number <= len(lines) or comparable(lines[number - 1]) != comparable(line):
                return number
    return None


# 観点ファイル

FRONT_MATTER = re.compile(r"---\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|\Z)")
HEADING = re.compile(" {0,3}#{1,6}[ \t]+([^\u2028\u2029]+?)(?:[ \t]+#+)?[ \t]*\\Z")
FENCE = re.compile(" {0,3}(`{3,}(?![^\u2028\u2029]*`)|~{3,})[ \t]*([^\u2028\u2029]*)")
FIELD_LINE = re.compile("([A-Za-z][A-Za-z0-9_-]*)[ \t]*:[ \t]*([^\u2028\u2029]*?)[ \t]*\\Z")
BLOCK_SCALAR = re.compile(r"([|>])[0-9+-]*\Z")
INDENTED_OR_BLANK = re.compile("(?:[ \t][^\u2028\u2029]*)?\\Z")
TITLE_FIELDS = ["shortDescription", "title", "name"]
DESCRIPTION_FIELDS = ["fullDescription", "description"]
TEXT_LIMIT = 1024


class Rule(NamedTuple):
    id: str
    short_description: object = None
    full_description: object = None
    help_uri: object = None


def clip(text):
    data = text.encode("utf-16-le", "surrogatepass")[: TEXT_LIMIT * 2]
    clipped = data.decode("utf-16-le", "surrogatepass")
    return clipped[:-1] if "\ud800" <= clipped[-1:] <= "\udbff" else clipped


def unquote_scalar(raw):
    if len(raw) >= 2 and raw[0] == raw[-1] == '"':
        parsed = parse_json(raw, "scalar")
        return parsed.value if isinstance(parsed, Ok) and isinstance(parsed.value, str) else raw[1:-1]
    return raw[1:-1].replace("''", "'") if len(raw) >= 2 and raw[0] == raw[-1] == "'" else raw


def block_scalar(style, following):
    lines = []
    for line in following:
        if not INDENTED_OR_BLANK.match(line):
            break
        lines.append(line.strip(JS_SPACES))
    return (" " if style == ">" else "\n").join(lines)


def front_matter_fields(front_matter):
    fields = {}
    lines = split_lines(front_matter)
    for at, line in enumerate(lines):
        found = FIELD_LINE.match(line)
        if found is None:
            continue
        key, raw = found.groups()
        style = BLOCK_SCALAR.match(raw)
        value = (unquote_scalar(raw) if style is None else block_scalar(style.group(1), lines[at + 1 :])).strip(JS_SPACES)
        if value != "":
            fields.setdefault(key, value)
    return fields


def first_field(fields, names):
    return next((clip(fields[name]) for name in names if name in fields), None)


def first_heading(body):
    """コードブロックの外にある、先頭の見出しの文を返す。"""
    opened = None
    for line in split_lines(body):
        fence = FENCE.match(line)
        heading = HEADING.match(line)
        if opened is None and heading:
            return clip(heading.group(1))
        if opened is None:
            opened = fence.group(1) if fence else None
        elif fence and fence.group(1).startswith(opened) and fence.group(2) == "":
            opened = None
    return None


def file_title(file):
    segments = file.split("/")
    name = segments[-1]
    parent = segments[-2] if len(segments) > 1 else ""
    if name.lower() == "skill.md" and parent != "":
        return clip(parent)
    dot = name.rfind(".")
    return clip(name[:dot] if dot > 0 else name)


def extract_rule(file, markdown, title):
    found = FRONT_MATTER.match(markdown)
    fields = front_matter_fields(found.group(1) or "") if found else {}
    body = markdown[found.end() :] if found else markdown
    help_uri = fields.get("helpUri")
    titles = (title, first_field(fields, TITLE_FIELDS), first_heading(body), file_title(file))
    return Rule(
        file,
        next(candidate for candidate in titles if candidate is not None),
        first_field(fields, DESCRIPTION_FIELDS),
        help_uri if help_uri is not None and is_http_uri(help_uri) else None,
    )


# レビュー結果の型

FORMAT_VERSION = 3
SOURCE_ROOT = "%SRCROOT%"
STATE_BASES = {"before": "BEFORE", "after": "AFTER"}
CRITERIA_BASE = "CRITERIA"
SIDES = ("before", "after")
LEVELS = ["error", "warning", "note"]
DIFF_STATUSES = ["added", "deleted", "modified", "renamed", "copied"]
FINDING_STATES = ["open", "completed", "not_planned"]
ACTION_STATES = {"comment": None, "complete": "completed", "reopen": "open", "dismiss": "not_planned"}
STATE_ACTIONS = {state: action for action, state in ACTION_STATES.items()}
ALLOWED_ACTIONS = {
    "open": ["comment", "complete", "dismiss"],
    "completed": ["comment", "reopen"],
    "not_planned": ["comment", "reopen"],
}


class Target(NamedTuple):
    path: str
    directory: bool


class Revision(NamedTuple):
    repository_uri: str
    revision_id: str
    branch: object = None


class FolderState(NamedTuple):
    label: object
    folder: str


class RevisionState(NamedTuple):
    label: object
    revision: Revision


class Pair(NamedTuple):
    status: str
    before: object
    after: object


class PathsSubject(NamedTuple):
    targets: list
    files: list


class DiffSubject(NamedTuple):
    before: object
    after: object
    changes: list
    pairs: list


class Criteria(NamedTuple):
    folder: str
    documents: dict
    unfinished: list


class Artifact(NamedTuple):
    side: object
    path: str
    contents: str


class Reply(NamedTuple):
    id: str
    time: str
    author: str
    author_kind: str
    action: str
    text: str


class Finding(NamedTuple):
    guid: str
    rule_id: object
    level: str
    message: str
    artifact: int
    region: Region
    fix: object = None
    replies: tuple = ()


class Tool(NamedTuple):
    name: str
    version: object = None
    information_uri: object = None


class Run(NamedTuple):
    guid: str
    tool: Tool
    start_time: str
    end_time: str
    successful: bool
    rules: list
    criteria: object
    artifacts: list
    findings: list
    subject: object


def make_pair(status, before, after):
    """変更の種類と、変更前と変更後の有無が合う組だけを作る。"""
    needed = (status != "added", status != "deleted")
    return Pair(status, before, after) if (before is not None, after is not None) == needed else None


def sort_changes(changes):
    return sorted(
        changes,
        key=lambda change: utf16_key((change.before if change.after is None else change.after) + "\0" + change.status),
    )


def base_id_of(side):
    return SOURCE_ROOT if side is None else STATE_BASES[side]


# 返信と状態


class NewReply(NamedTuple):
    id: str
    time: str
    author: str
    author_kind: str
    action: str
    text: str


def is_blank(text):
    return text.strip(JS_SPACES) == ""


def reply_problem(reply):
    """返信の誤りを、誤りのある項目と文の組で返す。"""
    if not UUID_V4.match(reply.id):
        return "id", "{}({})".format(UUID_V4_EXPECTED, reply.id)
    if utc_millis(reply.time) is None:
        return "timeUtc", "{}({})".format(UTC_DATE_TIME_EXPECTED, reply.time)
    if is_blank(reply.author):
        return "author.name", "書いた人の名前が空です"
    if reply.action == "dismiss" and reply.author_kind == "agent":
        return (
            "state",
            "エージェントの返信では、状態をnot_plannedにできません。予定なしとしてクローズすると決めるのは利用者だけです",
        )
    if reply.action == "dismiss" and is_blank(reply.text):
        return "message.text", "予定なしとしてクローズする理由が空です"
    if reply.action == "comment" and is_blank(reply.text):
        return "message.text", "状態を変えない返信の文が空です"
    return None


def make_reply(new_reply):
    problem = reply_problem(new_reply)
    return Ok(Reply(*new_reply)) if problem is None else Err(problem)


def sort_replies(replies):
    return tuple(sorted(replies, key=lambda reply: (utc_millis(reply.time), utf16_key(reply.id))))


def last_change(replies):
    changes = [reply for reply in sort_replies(replies) if ACTION_STATES[reply.action] is not None]
    return changes[-1] if changes else None


def state_of(replies):
    last = last_change(replies)
    return "open" if last is None else ACTION_STATES[last.action]


def not_planned_reason(replies):
    last = last_change(replies)
    return last.text if last is not None and last.action == "dismiss" else None


def requires_action(finding):
    return finding.level != "note" and state_of(finding.replies) == "open"


def open_count(run):
    return sum(1 for finding in run.findings if requires_action(finding))


def append_reply(replies, reply):
    """指摘の返信に1つ足す。状態の変え方か時刻の順が正しくなければ、誤りの文を返す。"""
    state = state_of(replies)
    if reply.action not in ALLOWED_ACTIONS[state]:
        reachable = [ACTION_STATES[action] for action in ALLOWED_ACTIONS[state] if ACTION_STATES[action] is not None]
        return Err("状態が{}の指摘は、{}にだけ変えられます".format(state, "、".join(reachable)))
    ordered = sort_replies(replies)
    if ordered and utc_millis(ordered[-1].time) > utc_millis(reply.time):
        return Err(
            "返信の時刻({})が、この指摘の最後の返信の時刻({})より前です。時計が合っているかを確かめてください".format(
                reply.time, ordered[-1].time
            )
        )
    return Ok(sort_replies(replies + (reply,)))


# 指摘ファイル

FINDINGS_FILE_KEYS = ["$schema", "criterion", "findings"]
CRITERION_KEYS = ["file", "title"]
FINDING_KEYS = ["file", "startLine", "startColumn", "endLine", "endColumn", "level", "message", "fix"]
FIX_KEYS = ["description", "lines"]
UNFINISHED_OPTION = "--unfinished-criterion"


class Draft(NamedTuple):
    rule_id: object
    level: str
    message: str
    path: str
    region: Region
    fix: object
    source: str


class CriterionRef(NamedTuple):
    file: str
    title: object
    completed: bool


class FindingsFile(NamedTuple):
    criterion: object
    drafts: list
    source: str


@steps
def read_region(value, path):
    json_value = yield as_object(value, path)
    start_line = yield positive_integer(field(json_value, "startLine"), path + ".startLine")
    start_column = yield optional(field(json_value, "startColumn"), positive_integer, path + ".startColumn")
    end_line = yield optional(field(json_value, "endLine"), positive_integer, path + ".endLine")
    end_column = yield optional(field(json_value, "endColumn"), positive_integer, path + ".endColumn")
    last_line = start_line if end_line is None else end_line
    if last_line < start_line:
        yield fail(path, "終了行が開始行より前です")
    if last_line == start_line and start_column is not None and end_column is not None and end_column < start_column:
        yield fail(path, "終了列が開始列より前です")
    return Region(start_line, start_column, end_line, end_column)


def read_criterion_file(text, path, identify):
    file = normalize_path(text)
    if is_absolute_path(file):
        return Ok(identify(file))
    if is_safe_relative_path(file):
        return Ok(file)
    return fail(path, "観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください({})".format(text))


@steps
def read_criterion_title(value, path):
    text = yield non_empty_string(value, path)
    return text if utf16_length(text) <= TEXT_LIMIT else (yield fail(path, "1024文字を超えています"))


@steps
def read_criterion_ref(value, path, identify):
    json_value = yield as_object(value, path)
    yield only_keys(json_value, CRITERION_KEYS, path)
    text = yield non_empty_string(field(json_value, "file"), path + ".file")
    file = yield read_criterion_file(text, path + ".file", identify)
    title = yield optional(field(json_value, "title"), read_criterion_title, path + ".title")
    return CriterionRef(file, title, True)


@steps
def read_draft_path(value, path):
    text = yield non_empty_string(value, path)
    file = normalize_path(text)
    if not is_safe_relative_path(file):
        yield fail(path, "ファイルを相対パスで書いてください({})".format(text))
    return file


@steps
def read_fix_line(value, path):
    line = yield as_string(value, path)
    if LINE_BREAK.search(line):
        yield fail(path, "1つの要素に改行を含められません。1行を1つの要素として書いてください")
    return line


@steps
def read_fix(value, path):
    json_value = yield as_object(value, path)
    yield only_keys(json_value, FIX_KEYS, path)
    description = yield non_empty_string(field(json_value, "description"), path + ".description")
    return Fix(description, (yield array_of(field(json_value, "lines"), path + ".lines", read_fix_line)))


@steps
def read_draft(value, path, rule_id):
    json_value = yield as_object(value, path)
    yield only_keys(json_value, FINDING_KEYS, path)
    file = yield read_draft_path(field(json_value, "file"), path + ".file")
    yield positive_integer(field(json_value, "startLine"), path + ".startLine")
    fix = yield optional(field(json_value, "fix"), read_fix, path + ".fix")
    level = yield optional(field(json_value, "level"), one_of, LEVELS, path + ".level")
    message = yield non_empty_string(field(json_value, "message"), path + ".message")
    region = yield read_region(json_value, path)
    return Draft(rule_id, level or "warning", message, file, region, fix, path)


@steps
def read_findings_envelope(text, source, identify):
    json_value = yield as_object((yield parse_json(text, source)), source)
    yield only_keys(json_value, FINDINGS_FILE_KEYS, source)
    criterion = yield optional(field(json_value, "criterion"), read_criterion_ref, source + ": criterion", identify)
    return criterion, (yield as_array(field(json_value, "findings"), source + ": findings"))


def parse_findings_file(text, source, identify):
    envelope = read_findings_envelope(text, source, identify)
    if isinstance(envelope, Err):
        return Err([envelope.error])
    criterion, items = envelope.value
    rule_id = None if criterion is None else criterion.file
    drafts = [read_draft(item, "{}: findings[{}]".format(source, at), rule_id) for at, item in enumerate(items)]
    return map_ok(collect(drafts), lambda found: FindingsFile(criterion, found, source))


def finished_criterion(file):
    if file.criterion is None:
        return fail(file.source, "観点のあるレビューでは、全ての指摘ファイルにcriterionを書いてください")
    return Ok((file.criterion, file.source + ": criterion.file"))


def unfinished_criterion(text, identify):
    read = read_criterion_file(text, UNFINISHED_OPTION, identify)
    return map_ok(read, lambda file: (CriterionRef(file, None, False), UNFINISHED_OPTION))


def combine_findings(files, unfinished, identify):
    """指摘と、観点の一覧を返す。観点を使わないレビューでは、観点の一覧はNoneになる。"""
    drafts = flat(file.drafts for file in files)
    if not unfinished and all(file.criterion is None for file in files):
        if len(files) > 1:
            return Err(["--findings: 観点を使わないレビューでは、指摘ファイルを1つにまとめてください"])
        return Ok((drafts, None))
    sourced, errors = separate(
        [finished_criterion(file) for file in files] + [unfinished_criterion(text, identify) for text in unfinished]
    )
    seen = set()
    for criterion, source in sourced:
        if criterion.file in seen:
            errors.append("{}: 観点ファイルが重複しています({})".format(source, criterion.file))
        seen.add(criterion.file)
    return Err(errors) if errors else Ok((drafts, [criterion for criterion, _ in sourced]))


def outside_changed_lines(changed, draft):
    lines = changed.get(draft.path)
    if lines is None:
        return [
            "{}: {}には変更された行がありません。差分のレビューでは、指摘を変更された行に付けます".format(
                draft.source, draft.path
            )
        ]
    outside = lines_outside(line_span(draft.region), lines)
    if not outside:
        return []
    return [
        "{0}: {1}の{2}行目は変更された行ではありません。{1}で変更された行は{3}行目です".format(
            draft.source, draft.path, describe_ranges(outside), describe_ranges(line_ranges(lines))
        )
    ]


def outside_snapshot(draft, contents):
    if is_inside(contents, draft.region):
        return []
    return [
        "{}: {}に指摘の位置({}行目)がありません。行と列は、ファイルの行数と各行の長さの範囲内に収めてください".format(
            draft.source, draft.path, describe_ranges([line_span(draft.region)])
        )
    ]


# 変更の一覧

SPEC_KEYS = ["$schema", "before", "after", "changes"]
FOLDER_STATE_KEYS = ["folder", "label"]
REVISION_STATE_KEYS = ["repositoryUri", "revisionId", "branch", "label"]
CHANGE_KEYS = ["status", "before", "after"]
ONE_SIDED = {"added": "addedにはafterだけを書きます", "deleted": "deletedにはbeforeだけを書きます"}


class DiffSpec(NamedTuple):
    states: dict
    changes: list


@steps
def read_revision(json_value, path):
    uri = yield non_empty_string(field(json_value, "repositoryUri"), path + ".repositoryUri")
    if not is_absolute_uri(uri):
        yield fail(path + ".repositoryUri", "絶対URIではありません({})".format(uri))
    revision_id = yield non_empty_string(field(json_value, "revisionId"), path + ".revisionId")
    branch = yield optional(field(json_value, "branch"), non_empty_string, path + ".branch")
    return Revision(uri, revision_id, branch)


@steps
def read_state_folder(value, path):
    text = yield as_string(value, path)
    folder = normalize_path(text)
    if not is_workspace_path(folder):
        yield fail(path, "ワークスペース内のフォルダを相対パスで書いてください({})".format(text))
    return folder


@steps
def read_diff_state(value, path):
    json_value = yield as_object(value, path)
    label = (yield optional(field(json_value, "label"), as_string, path + ".label")) or None
    if "folder" not in json_value:
        yield only_keys(json_value, REVISION_STATE_KEYS, path)
        revision = yield read_revision(json_value, path)
        return RevisionState(label, revision._replace(repository_uri=public_uri(revision.repository_uri)))
    if any(key in json_value for key in ("revisionId", "repositoryUri", "branch")):
        yield fail(path, "folderとリビジョンの項目は、どちらか一方だけを書きます")
    yield only_keys(json_value, FOLDER_STATE_KEYS, path)
    return FolderState(label, (yield read_state_folder(json_value["folder"], path + ".folder")))


@steps
def read_changed_path(value, path):
    if value is MISSING or value is None:
        return None
    text = yield as_string(value, path)
    normalized = normalize_path(text)
    if not is_safe_relative_path(normalized):
        yield fail(path, "状態のフォルダ内のファイルを相対パスで書いてください({})".format(text))
    return normalized


@steps
def read_change(value, path):
    json_value = yield as_object(value, path)
    yield only_keys(json_value, CHANGE_KEYS, path)
    status = yield one_of(field(json_value, "status"), DIFF_STATUSES, path + ".status")
    before = yield read_changed_path(field(json_value, "before"), path + ".before")
    after = yield read_changed_path(field(json_value, "after"), path + ".after")
    both_sides = status + "にはbeforeとafterの両方を書きます"
    return make_pair(status, before, after) or (yield fail(path, ONE_SIDED.get(status, both_sides)))


@steps
def read_spec_head(text, source):
    json_value = yield as_object((yield parse_json(text, source)), source)
    yield only_keys(json_value, SPEC_KEYS, source)
    states = {}
    for side in SIDES:
        states[side] = yield read_diff_state(field(json_value, side), "{}: {}".format(source, side))
    return states, (yield as_array(field(json_value, "changes"), source + ": changes"))


def parse_diff_spec(text, source):
    head = read_spec_head(text, source)
    if isinstance(head, Err):
        return Err([head.error])
    states, items = head.value
    changes, errors = separate(
        [read_change(item, "{}: changes[{}]".format(source, at)) for at, item in enumerate(items)]
    )
    if errors:
        return Err(errors)
    seen = set()
    for at, change in enumerate(changes):
        if change.after is not None and change.after in seen:
            errors.append(
                "{}: changes[{}].after: 変更後のファイルパスが複数の変更で重複しています({})".format(source, at, change.after)
            )
        seen.add(change.after)
    return Err(errors) if errors else Ok(DiffSpec(states, changes))


def side_folder(state, extracted, side):
    option = "--{}-dir".format(side)
    if isinstance(state, FolderState):
        return Ok(state.folder) if extracted is None else fail(option, side + "にfolderを指定した時は使えません")
    if extracted is None:
        return fail(option, side + "にリビジョンを指定した時は、そのリビジョンを取り出したフォルダを指定してください")
    return Ok(extracted)


def resolve_diff_folders(spec, extracted):
    folders = collect([side_folder(spec.states[side], extracted[side], side) for side in SIDES])
    return map_ok(folders, lambda found: dict(zip(SIDES, found)))


# スナップショットを取るファイルの計画


class Need(NamedTuple):
    side: object
    path: str
    file: str
    sources: list


class Plan(NamedTuple):
    needs: list
    finding_at: list
    pairs: list


def plan_artifacts(drafts, diff):
    """指摘のあるファイルと、その変更の両側を、スナップショットを取るファイルとして並べる。"""
    changes = diff.spec.changes if diff else []
    draft_side = "after" if diff else None
    sources = {}

    def need(side, path, source):
        if path is None:
            return None
        sources.setdefault((side, path), []).append(source)
        return side, path

    used = []
    finding_keys = []
    for draft in drafts:
        finding_keys.append(need(draft_side, draft.path, draft.source))
        used += [at for at, change in enumerate(changes) if change.after == draft.path][:1]
    change_keys = []
    for at in unique(used):
        source = "{}: changes[{}]".format(diff.changes_file, at)
        change = changes[at]
        change_keys.append((change.status, need("before", change.before, source), need("after", change.after, source)))
    ordered = sorted(sources, key=lambda key: utf16_key("{}/{}".format(key[0] or "", key[1])))
    index_of = {key: at for at, key in enumerate(ordered)}
    needs = [
        Need(side, path, join_path(diff.folders[side], path) if diff else path, sources[side, path])
        for side, path in ordered
    ]
    pairs = [make_pair(status, index_of.get(before), index_of.get(after)) for status, before, after in change_keys]
    return Plan(needs, [index_of[key] for key in finding_keys], sorted(pairs, key=lambda pair: pair.after))


# 結果ファイルの書き出し

SCHEMA_URI = "https://json.schemastore.org/sarif-2.1.0.json"
UNFINISHED_MESSAGE = "この観点のレビューを終えていません"
MANAGED_SUPPRESSION = {"kind": "external", "status": "accepted"}
CHANGE_ROLES = {"added": "added", "copied": "added", "modified": "modified", "renamed": "renamed", "deleted": "deleted"}


def escape_braces(text):
    return text.replace("{", "{{").replace("}", "}}")


def message_json(text):
    return None if text is None else {"text": escape_braces(text)}


def fenced_block(text, info):
    longest = max((len(run) for run in re.findall("`+", text)), default=0)
    fence = "`" * max(3, longest + 1)
    return "{}{}\n{}\n{}".format(fence, info, text, fence)


def fenced_text(block, info):
    fence = re.match("`{3,}", block)
    if fence is None:
        return None
    text = block[fence.end() + len(info) + 1 : max(0, len(block) - fence.end() - 1)]
    return text if fenced_block(text, info) == block else None


def rule_json(rule, document):
    help_json = None
    if document is not None:
        fallback = next(text for text in (rule.full_description, rule.short_description, rule.id) if text is not None)
        help_json = {"text": escape_braces(fallback), "markdown": escape_braces(fenced_block(document, "markdown"))}
    return defined(
        id=rule.id,
        shortDescription=message_json(rule.short_description),
        fullDescription=message_json(rule.full_description),
        helpUri=rule.help_uri,
        help=help_json,
    )


def location_json(side, path):
    return {"uri": path_to_uri(path), "uriBaseId": base_id_of(side)}


def region_json(region):
    return defined(
        startLine=region.start_line,
        startColumn=region.start_column,
        endLine=region.end_line,
        endColumn=region.end_column,
    )


def state_json(state):
    folder = {"uri": folder_uri(state.folder), "uriBaseId": SOURCE_ROOT} if isinstance(state, FolderState) else {}
    return dict(folder, **defined(description=message_json(state.label)))


def revision_json(revision):
    return defined(repositoryUri=revision.repository_uri, revisionId=revision.revision_id, branch=revision.branch)


def bases_json(run):
    bases = {}
    if run.criteria is not None:
        bases[CRITERIA_BASE] = {"uri": folder_uri(run.criteria.folder), "uriBaseId": SOURCE_ROOT}
    if isinstance(run.subject, DiffSubject):
        bases[STATE_BASES["before"]] = state_json(run.subject.before)
        bases[STATE_BASES["after"]] = state_json(run.subject.after)
    return bases or None


def provenance_json(run):
    if not isinstance(run.subject, DiffSubject) or not isinstance(run.subject.after, RevisionState):
        return None
    return [dict(revision_json(run.subject.after.revision), mappedTo={"uriBaseId": STATE_BASES["after"]})]


def pair_of(run, artifact, at):
    if not isinstance(run.subject, DiffSubject) or artifact.side != "after":
        return None
    return next((pair for pair in run.subject.pairs if pair.after == at), None)


def scan_roles(run, artifact, pair, at):
    scanned = pair is not None if isinstance(run.subject, DiffSubject) else artifact.path in run.subject.files
    if scanned:
        return ["analysisTarget"]
    return ["resultFile"] if any(finding.artifact == at for finding in run.findings) else []


def previous_json(location):
    return {"reviewRun": {"previous": location}}


def artifact_json(run, artifact, at):
    pair = pair_of(run, artifact, at)
    roles = scan_roles(run, artifact, pair, at)
    if artifact.side == "after":
        roles = roles + ["unmodified" if pair is None else CHANGE_ROLES[pair.status]]
    properties = None
    if pair is not None and pair.before is not None:
        source = run.artifacts[pair.before]
        properties = previous_json(dict(location_json(source.side, source.path), index=pair.before))
    return defined(
        location=location_json(artifact.side, artifact.path),
        roles=roles or None,
        contents={"text": artifact.contents},
        properties=properties,
    )


def path_entries(run):
    snapshots = {artifact.path for artifact in run.artifacts}
    directories = {target.path for target in run.subject.targets if target.directory}
    return [
        {
            "location": location_json(None, path),
            "roles": ["analysisTarget", "directory"] if path in directories else ["analysisTarget"],
        }
        for path in utf16_sorted(directories.union(run.subject.files))
        if path not in snapshots
    ]


def change_entry(change):
    if change.after is None:
        return {"location": location_json("before", change.before), "roles": ["analysisTarget", "deleted"]}
    previous = None if change.before is None else previous_json(location_json("before", change.before))
    return defined(
        location=location_json("after", change.after),
        roles=["analysisTarget", CHANGE_ROLES[change.status]],
        properties=previous,
    )


def listed_artifacts(run):
    if isinstance(run.subject, PathsSubject):
        return path_entries(run)
    snapshots = {run.artifacts[pair.after].path for pair in run.subject.pairs if pair.after is not None}
    return [change_entry(change) for change in run.subject.changes if change.after not in snapshots]


def reply_json(reply):
    return defined(
        id=reply.id,
        timeUtc=reply.time,
        author={"name": reply.author, "kind": reply.author_kind},
        message={"text": reply.text},
        state=ACTION_STATES[reply.action],
    )


def suppressions_json(replies):
    reason = not_planned_reason(replies)
    return [] if reason is None else [dict(MANAGED_SUPPRESSION, justification=reason)]


def fixes_json(finding, artifact):
    if finding.fix is None:
        return None
    replacement = replace_lines(artifact.contents, line_span(finding.region), finding.fix.lines)
    change = {
        "artifactLocation": dict(location_json(artifact.side, artifact.path), index=finding.artifact),
        "replacements": [
            {"deletedRegion": region_json(replacement.region), "insertedContent": {"text": replacement.inserted}}
        ],
    }
    return [{"description": message_json(finding.fix.description), "artifactChanges": [change]}]


def result_json(run, finding):
    artifact = run.artifacts[finding.artifact]
    rule_index = None if finding.rule_id is None else [rule.id for rule in run.rules].index(finding.rule_id)
    location = {
        "physicalLocation": {
            "artifactLocation": dict(location_json(artifact.side, artifact.path), index=finding.artifact),
            "region": region_json(finding.region),
        }
    }
    return defined(
        guid=finding.guid,
        ruleId=finding.rule_id,
        ruleIndex=rule_index,
        level=finding.level,
        message=message_json(finding.message),
        locations=[location],
        fixes=fixes_json(finding, artifact),
        suppressions=[],
    )


def driver_json(run):
    documents = {} if run.criteria is None else run.criteria.documents
    return {
        "name": run.tool.name,
        "version": run.tool.version,
        "fullName": "{} {}".format(run.tool.name, run.tool.version),
        "rules": [rule_json(rule, documents.get(rule.id)) for rule in run.rules],
    }


def invocation_json(run):
    ids = [rule.id for rule in run.rules]
    unfinished = [] if run.criteria is None else run.criteria.unfinished
    return {
        "executionSuccessful": run.successful,
        "startTimeUtc": run.start_time,
        "endTimeUtc": run.end_time,
        "toolExecutionNotifications": [
            {
                "level": "error",
                "message": {"text": UNFINISHED_MESSAGE},
                "associatedRule": {"id": rule_id, "index": ids.index(rule_id)},
            }
            for rule_id in unfinished
        ],
    }


def base_revision_json(run):
    if not isinstance(run.subject, DiffSubject) or not isinstance(run.subject.before, RevisionState):
        return None
    return {"reviewRun": {"baseRevision": revision_json(run.subject.before.revision)}}


def render_sarif(run):
    artifacts = [artifact_json(run, artifact, at) for at, artifact in enumerate(run.artifacts)]
    run_json = defined(
        tool={"driver": driver_json(run)},
        automationDetails={"guid": run.guid},
        invocations=[invocation_json(run)],
        originalUriBaseIds=bases_json(run),
        versionControlProvenance=provenance_json(run),
        columnKind="utf16CodeUnits",
        artifacts=artifacts + listed_artifacts(run),
        results=[result_json(run, finding) for finding in run.findings],
        properties=base_revision_json(run),
    )
    log = {
        "$schema": SCHEMA_URI,
        "version": "2.1.0",
        "runs": [run_json],
        "properties": {"reviewRun": {"formatVersion": FORMAT_VERSION}},
    }
    return json_text(log) + "\n"


# 結果ファイルの読み取り

RUN = "runs[0]"
DRIVER = RUN + ".tool.driver"
INVOCATION = RUN + ".invocations[0]"
NOTIFICATIONS = INVOCATION + ".toolExecutionNotifications"
CRITERIA_PATH = "{}.originalUriBaseIds.{}".format(RUN, CRITERIA_BASE)
SUCCESSFUL_BUT_UNFINISHED = "終えていない観点の通知があるのに、trueになっています。falseにしてください"
FINDING_BEFORE_CHANGE = "変更前のファイル(BEFORE)を指しています。差分のレビューの指摘は、変更後のファイル(AFTER)に付けてください"
PLACEHOLDER = re.compile(r"\{\{|\}\}|\{([0-9]+)\}")
OUTSIDE_SNAPSHOT = "スナップショットの範囲外です。行と列は、スナップショットの行数と各行の長さ(UTF-16コード単位)の範囲内に収めてください"
REVIEW_ROLES = ("added", "modified", "renamed")


class Previous(NamedTuple):
    path: str
    index: object


class Entry(NamedTuple):
    path: str
    side: object
    roles: list
    contents: object
    previous: object


class Entries(NamedTuple):
    entries: list
    artifacts: list
    snapshots: list


class ReadReplacement(NamedTuple):
    region: Region
    inserted: object


class ReadFixChange(NamedTuple):
    entry: int
    replacements: list


class ReadFix(NamedTuple):
    description: object
    changes: list


@steps
def read_region_in(value, path, contents):
    region = yield read_region(value, path)
    if contents is not None and not is_inside(contents, region):
        yield fail(path, OUTSIDE_SNAPSHOT)
    return region


@steps
def read_message(value, path, text_format="text"):
    json_value = yield as_object(value, path)
    text = yield as_string(field(json_value, text_format), "{}.{}".format(path, text_format))
    values = (yield optional(field(json_value, "arguments"), array_of, path + ".arguments", as_string)) or []
    if "{" not in text and "}" not in text:
        return text
    for found in PLACEHOLDER.finditer(text):
        if found.group(1) is not None and int(found.group(1)) >= len(values):
            yield fail(path + ".arguments", found.group() + "に対応する要素がありません")
    return PLACEHOLDER.sub(
        lambda found: found.group()[1:] if found.group(1) is None else values[int(found.group(1))], text
    )


@steps
def read_criterion_body(json_value, path, has_criteria):
    help_json = yield optional(field(json_value, "help"), as_object, path + ".help")
    if not has_criteria or help_json is None or "markdown" not in help_json:
        return None
    markdown = yield read_message(help_json, path + ".help", "markdown")
    body = fenced_text(markdown, "markdown")
    if body is None:
        yield fail(path + ".help.markdown", "観点ファイルの本文を、言語名markdownのコードブロックに入れていません")
    return body


@steps
def read_rule(value, path, has_criteria):
    json_value = yield as_object(value, path)
    short = yield optional(field(json_value, "shortDescription"), read_message, path + ".shortDescription")
    full = yield optional(field(json_value, "fullDescription"), read_message, path + ".fullDescription")
    help_uri = yield optional(field(json_value, "helpUri"), as_string, path + ".helpUri")
    rule_id = yield as_string(field(json_value, "id"), path + ".id")
    return Rule(rule_id, short, full, help_uri), (yield read_criterion_body(json_value, path, has_criteria))


def rule_id_at(rules, at):
    rule = item_at(rules, at)
    return None if rule is None else rule.id


@steps
def read_notification(value, path, rules):
    json_value = yield as_object(value, path)
    rule_path = path + ".associatedRule"
    rule = yield as_object(field(json_value, "associatedRule"), rule_path)
    rule_id = yield non_empty_string(field(rule, "id"), rule_path + ".id")
    at = yield optional(field(rule, "index"), as_index, rule_path + ".index")
    if at is not None and rule_id_at(rules, at) != rule_id:
        yield fail(rule_path + ".index", "tool.driver.rulesの{}を指していません".format(rule_id))
    return rule_id


@steps
def read_unfinished(invocation, rules, has_criteria):
    notifications = field(invocation, "toolExecutionNotifications")
    unfinished = (yield optional(notifications, array_of, NOTIFICATIONS, read_notification, rules)) or []
    if unfinished and not has_criteria:
        yield fail(NOTIFICATIONS, "originalUriBaseIds.CRITERIAの無い実行に、未完了の観点の通知があります")
    return unfinished


def review_run_props(json_value):
    properties = field(json_value, "properties")
    return field(properties, "reviewRun") if isinstance(properties, dict) else MISSING


@steps
def read_previous(value, path):
    location = yield as_object(value, path)
    base = yield as_string(field(location, "uriBaseId"), path + ".uriBaseId")
    if base != STATE_BASES["before"]:
        yield fail(path + ".uriBaseId", "BEFOREではありません({})".format(base))
    file = yield uri_to_path((yield non_empty_string(field(location, "uri"), path + ".uri")), path + ".uri")
    if not is_safe_relative_path(file):
        yield fail(path + ".uri", "{}内を指す相対パスではありません({})".format(base, file))
    return Previous(file, (yield optional(field(location, "index"), as_index, path + ".index")))


@steps
def read_entry_location(json_value, path, is_diff):
    location = yield as_object(field(json_value, "location"), path + ".location")
    base = yield as_string(field(location, "uriBaseId"), path + ".location.uriBaseId")
    sides = {"BEFORE": "before", "AFTER": "after"} if is_diff else {SOURCE_ROOT: None}
    if base not in sides:
        expected = "BEFOREかAFTER" if is_diff else SOURCE_ROOT
        yield fail(path + ".location.uriBaseId", "{}ではありません({})".format(expected, base))
    uri_path = path + ".location.uri"
    file = yield uri_to_path((yield non_empty_string(field(location, "uri"), uri_path)), uri_path)
    return file, base, sides[base]


@steps
def read_entry_contents(value, path):
    contents = yield as_object(value, path)
    return (yield as_string(field(contents, "text"), path + ".text"))


@steps
def read_entry(value, path, is_diff):
    json_value = yield as_object(value, path)
    file, base, side = yield read_entry_location(json_value, path, is_diff)
    contents = yield optional(field(json_value, "contents"), read_entry_contents, path + ".contents")
    if not (is_workspace_path(file) if contents is None else is_safe_relative_path(file)):
        yield fail(path + ".location.uri", "{}内を指す相対パスではありません({})".format(base, file))
    roles = (yield optional(field(json_value, "roles"), array_of, path + ".roles", as_string)) or []
    props = review_run_props(json_value)
    previous = field(props, "previous") if isinstance(props, dict) else MISSING
    previous_path = path + ".properties.reviewRun.previous"
    return Entry(file, side, roles, contents, (yield optional(previous, read_previous, previous_path)))


def make_entries(entries):
    artifacts = []
    snapshots = []
    for entry in entries:
        snapshots.append(None if entry.contents is None else len(artifacts))
        if entry.contents is not None:
            artifacts.append(Artifact(entry.side, entry.path, entry.contents))
    return Entries(entries, artifacts, snapshots)


@steps
def snapshot_at(entries, value, path):
    at = yield as_index(value, path)
    if at >= len(entries.entries):
        yield fail(path, "artifactsの範囲外です")
    snapshot = entries.snapshots[int(at)]
    if snapshot is None:
        yield fail(path, "artifacts[{}]にcontents.textがありません".format(number_text(at)))
    return snapshot


def check_reference(entries, at, base, file, path):
    entry = entries.entries[int(at)]
    if entry.path == file and base_id_of(entry.side) == base:
        return Ok(int(at))
    return fail(path, "uriとuriBaseIdが、indexの指すartifacts[{}]と違います({} {})".format(number_text(at), base, file))


@steps
def read_reference(value, path, entries, indexed):
    json_value = yield as_object(value, path)
    base = yield as_string(field(json_value, "uriBaseId"), path + ".uriBaseId")
    file = yield uri_to_path((yield non_empty_string(field(json_value, "uri"), path + ".uri")), path + ".uri")
    if not indexed and "index" not in json_value:
        matching = [
            at for at, entry in enumerate(entries.entries) if entry.path == file and base_id_of(entry.side) == base
        ]
        if not matching:
            yield fail(path, "uriとuriBaseIdの指すファイルがartifactsにありません({} {})".format(base, file))
        return matching[0]
    at = yield as_index(field(json_value, "index"), path + ".index")
    if at >= len(entries.entries):
        yield fail(path + ".index", "artifactsの範囲外です")
    return (yield check_reference(entries, at, base, file, path))


@steps
def read_reply(value, path):
    json_value = yield as_object(value, path)
    author = yield as_object(field(json_value, "author"), path + ".author")
    state = yield optional(field(json_value, "state"), one_of, FINDING_STATES, path + ".state")
    reply_id = yield as_string(field(json_value, "id"), path + ".id")
    time_utc = yield as_string(field(json_value, "timeUtc"), path + ".timeUtc")
    name = yield as_string(field(author, "name"), path + ".author.name")
    kind = yield one_of(field(author, "kind"), ["person", "agent"], path + ".author.kind")
    message = yield as_object(field(json_value, "message"), path + ".message")
    text = yield as_string(field(message, "text"), path + ".message.text")
    reply = make_reply(NewReply(reply_id, time_utc, name, kind, STATE_ACTIONS[state], text))
    if isinstance(reply, Err):
        yield fail("{}.{}".format(path, reply.error[0]), reply.error[1])
    return reply.value


def raw_replies(result):
    props = review_run_props(result)
    return field(props, "replies") if isinstance(props, dict) else MISSING


@steps
def read_replies(json_value, path):
    replies_path = path + ".properties.reviewRun.replies"
    replies = (yield optional(raw_replies(json_value), array_of, replies_path, read_reply)) or []
    seen = set()
    for at, reply in enumerate(replies):
        if reply.id in seen:
            yield fail("{}[{}].id".format(replies_path, at), "前の返信と同じidです")
        seen.add(reply.id)
    return sort_replies(replies)


def is_managed_suppression(value):
    return isinstance(value, dict) and all(value.get(key) == expected for key, expected in MANAGED_SUPPRESSION.items())


@steps
def check_suppressions(json_value, path, reason):
    suppressions_path = path + ".suppressions"
    items = (yield optional(field(json_value, "suppressions"), as_array, suppressions_path)) or []
    managed = []
    for at, item in enumerate(items):
        if is_managed_suppression(item):
            justification = "{}[{}].justification".format(suppressions_path, at)
            managed.append((yield as_string(field(item, "justification"), justification)))
    if reason is None and managed:
        yield fail(suppressions_path, "予定なしとしてクローズしていない指摘に抑制があります")
    if reason is not None and managed != [reason]:
        yield fail(suppressions_path, "最後に予定なしとしてクローズした返信の理由と一致する抑制要素が1件ではありません")


@steps
def read_replacement(value, path, contents):
    json_value = yield as_object(value, path)
    inserted = yield optional(field(json_value, "insertedContent"), as_object, path + ".insertedContent")
    region = yield read_region_in(field(json_value, "deletedRegion"), path + ".deletedRegion", contents)
    if inserted is None:
        return ReadReplacement(region, None)
    return ReadReplacement(region, (yield as_string(field(inserted, "text"), path + ".insertedContent.text")))


@steps
def read_fix_change(value, path, entries):
    json_value = yield as_object(value, path)
    location = field(json_value, "artifactLocation")
    entry = yield read_reference(location, path + ".artifactLocation", entries, False)
    contents = entries.entries[entry].contents
    replacements = field(json_value, "replacements")
    return ReadFixChange(entry, (yield array_of(replacements, path + ".replacements", read_replacement, contents)))


@steps
def read_fix_proposal(value, path, entries):
    json_value = yield as_object(value, path)
    description = yield optional(field(json_value, "description"), read_message, path + ".description")
    changes = field(json_value, "artifactChanges")
    return ReadFix(description, (yield array_of(changes, path + ".artifactChanges", read_fix_change, entries)))


def supported_fix(fixes, entry, contents, region):
    """指摘の行を丸ごと置き換える、1か所だけの修正案なら返す。"""
    if len(fixes) != 1 or fixes[0].description is None or len(fixes[0].changes) != 1:
        return None
    change = fixes[0].changes[0]
    if change.entry != entry or len(change.replacements) != 1 or change.replacements[0].inserted is None:
        return None
    lines = lines_of_replacement(contents, line_span(region), Replacement(*change.replacements[0]))
    return None if lines is None else Fix(fixes[0].description, lines)


@steps
def read_finding_rule(json_value, path, rules):
    if rules:
        rule_id = yield non_empty_string(field(json_value, "ruleId"), path + ".ruleId")
        at = yield optional(field(json_value, "ruleIndex"), as_index, path + ".ruleIndex")
        if at is not None and rule_id_at(rules, at) != rule_id:
            yield fail(path + ".ruleIndex", "tool.driver.rulesの{}を指していません".format(rule_id))
        return rule_id
    rule_id = yield optional(field(json_value, "ruleId"), non_empty_string, path + ".ruleId")
    if rule_id is None and "ruleIndex" in json_value:
        yield fail(path + ".ruleIndex", "ruleIdが無い指摘には書けません")
    return rule_id


@steps
def read_finding(value, path, entries, rules):
    json_value = yield as_object(value, path)
    rule_id = yield read_finding_rule(json_value, path, rules)
    location_path = path + ".locations[0]"
    location = yield as_object((yield single(field(json_value, "locations"), path + ".locations")), location_path)
    physical_path = location_path + ".physicalLocation"
    physical = yield as_object(field(location, "physicalLocation"), physical_path)
    reference_path = physical_path + ".artifactLocation"
    entry = yield read_reference(field(physical, "artifactLocation"), reference_path, entries, True)
    snapshot = yield snapshot_at(entries, entry, reference_path + ".index")
    if entries.entries[entry].side == "before":
        yield fail(reference_path, FINDING_BEFORE_CHANGE)
    contents = entries.artifacts[snapshot].contents
    region = yield read_region_in(field(physical, "region"), physical_path + ".region", contents)
    guid = yield as_string(field(json_value, "guid"), path + ".guid")
    if not GUID.match(guid):
        yield fail(path + ".guid", GUID_EXPECTED)
    level = yield one_of(field(json_value, "level"), LEVELS, path + ".level")
    message = yield read_message(field(json_value, "message"), path + ".message")
    fixes = (yield optional(field(json_value, "fixes"), array_of, path + ".fixes", read_fix_proposal, entries)) or []
    replies = yield read_replies(json_value, path)
    yield check_suppressions(json_value, path, not_planned_reason(replies))
    fix = supported_fix(fixes, entry, contents, region)
    return Finding(guid, rule_id, level, message, snapshot, region, fix, replies)


@steps
def read_folder_uri(value, path):
    uri = yield non_empty_string(value, path)
    folder = yield uri_to_path(uri if uri == "./" or not uri.endswith("/") else uri[:-1], path)
    if not is_workspace_path(folder):
        yield fail(path, "ワークスペース内のフォルダを指す相対パスではありません({})".format(folder))
    return folder


@steps
def read_result_revision(value, path):
    return (yield read_revision((yield as_object(value, path)), path))


@steps
def read_result_state(bases, side, clash, read_state_revision):
    """uriのある状態をフォルダとして、無い状態をリビジョンとして読む。clashは、フォルダの時には書けないリビジョンの場所である。"""
    path = "{}.originalUriBaseIds.{}".format(RUN, STATE_BASES[side])
    json_value = yield as_object(field(bases, STATE_BASES[side]), path)
    label = yield optional(field(json_value, "description"), read_message, path + ".description")
    folder = yield optional(field(json_value, "uri"), read_folder_uri, path + ".uri")
    if folder is None:
        return RevisionState(label, (yield read_state_revision()))
    if clash is not None:
        yield fail(clash, "originalUriBaseIds.{}にuriがある時は書けません".format(STATE_BASES[side]))
    return FolderState(label, folder)


def read_before(bases, run):
    path = RUN + ".properties.reviewRun.baseRevision"
    props = review_run_props(run)

    @steps
    def revision():
        properties = yield as_object(field(run, "properties"), RUN + ".properties")
        found = yield as_object(field(properties, "reviewRun"), RUN + ".properties.reviewRun")
        return (yield read_result_revision(field(found, "baseRevision"), path))

    clash = path if isinstance(props, dict) and "baseRevision" in props else None
    return read_result_state(bases, "before", clash, revision)


def read_after(bases, run):
    path = RUN + ".versionControlProvenance"

    @steps
    def revision():
        provenance = yield single(field(run, "versionControlProvenance"), path)
        return (yield read_result_revision(provenance, path + "[0]"))

    return read_result_state(bases, "after", path if "versionControlProvenance" in run else None, revision)


def change_role(entry):
    return next((role for role in REVIEW_ROLES if role in entry.roles), None)


def status_of(role, previous):
    return "copied" if role == "added" and previous is not None else role


@steps
def read_pair(entry, at, entries):
    role = change_role(entry)
    after = entries.snapshots[at]
    if after is None or role is None:
        return []
    path = "{}.artifacts[{}].properties.reviewRun.previous".format(RUN, at)
    before = None
    if entry.previous is not None:
        index = MISSING if entry.previous.index is None else entry.previous.index
        before = yield snapshot_at(entries, index, path + ".index")
        yield check_reference(entries, index, STATE_BASES["before"], entry.previous.path, path)
    pair = make_pair(status_of(role, entry.previous), before, after)
    return [pair] if pair else (yield fail(path, role + "ですが、変更前のファイルの情報がありません"))


def read_entry_change(entry, at):
    path = "{}.artifacts[{}]".format(RUN, at)
    if "analysisTarget" not in entry.roles:
        return Ok([])
    if entry.side == "before":
        if "deleted" in entry.roles:
            return Ok([Pair("deleted", entry.path, None)])
        return fail(path + ".roles", "変更前のファイルですが、deletedがありません")
    role = change_role(entry)
    if role is None:
        return fail(path + ".roles", "変更の種類がありません")
    before = None if entry.previous is None else entry.previous.path
    change = make_pair(status_of(role, entry.previous), before, entry.path)
    if change is None:
        return fail(path + ".properties.reviewRun.previous", role + "ですが、変更前のファイルの情報がありません")
    return Ok([change])


@steps
def read_diff_subject(run, bases, entries):
    pairs = yield first_failure([read_pair(entry, at, entries) for at, entry in enumerate(entries.entries)])
    changes = yield first_failure([read_entry_change(entry, at) for at, entry in enumerate(entries.entries)])
    before = yield read_before(bases, run)
    after = yield read_after(bases, run)
    return DiffSubject(before, after, sort_changes(flat(changes)), flat(pairs))


def ancestors(path):
    segments = path.split("/")
    return [""] + ["/".join(segments[:count]) for count in range(1, len(segments))] if path else []


def read_paths_subject(entries):
    scanned = [entry for entry in entries.entries if "analysisTarget" in entry.roles]
    paths = {entry.path for entry in scanned}
    targets = [
        Target(entry.path, "directory" in entry.roles)
        for entry in scanned
        if not any(ancestor in paths for ancestor in ancestors(entry.path))
    ]
    files = {entry.path for entry in scanned if "directory" not in entry.roles}
    return PathsSubject(sorted(targets, key=lambda target: utf16_key(target.path)), utf16_sorted(files))


@steps
def read_format_version(log):
    path = "properties.reviewRun.formatVersion"
    yield one_of(field(log, "version"), ["2.1.0"], "version")
    properties = yield as_object(field(log, "properties"), "properties")
    props = yield as_object(field(properties, "reviewRun"), "properties.reviewRun")
    version = yield positive_integer(field(props, "formatVersion"), path)
    if version != FORMAT_VERSION:
        yield fail(
            path,
            "このReviewdeskで対応していない形式のバージョンです({})。対応しているのは{}だけです".format(
                number_text(version), FORMAT_VERSION
            ),
        )


@steps
def read_run_guid(run):
    path = RUN + ".automationDetails"
    details = yield as_object(field(run, "automationDetails"), path)
    guid = yield as_string(field(details, "guid"), path + ".guid")
    return guid if UUID_V4.match(guid) else (yield fail(path + ".guid", UUID_V4_EXPECTED))


@steps
def read_tool(driver):
    version = yield optional(field(driver, "version"), as_string, DRIVER + ".version")
    uri = yield optional(field(driver, "informationUri"), as_string, DRIVER + ".informationUri")
    return Tool((yield non_empty_string(field(driver, "name"), DRIVER + ".name")), version, uri)


@steps
def read_times(invocation):
    start = yield utc_date_time(field(invocation, "startTimeUtc"), INVOCATION + ".startTimeUtc")
    end = yield utc_date_time(field(invocation, "endTimeUtc"), INVOCATION + ".endTimeUtc")
    if utc_millis(end) < utc_millis(start):
        yield fail(INVOCATION + ".endTimeUtc", "開始時刻(startTimeUtc)より前です")
    successful = yield as_boolean(field(invocation, "executionSuccessful"), INVOCATION + ".executionSuccessful")
    return start, end, successful


@steps
def read_criteria(bases, rules, unfinished):
    if CRITERIA_BASE not in bases:
        return None
    json_value = yield as_object(bases[CRITERIA_BASE], CRITERIA_PATH)
    folder = yield read_folder_uri(field(json_value, "uri"), CRITERIA_PATH + ".uri")
    return Criteria(folder, {rule.id: body for rule, body in rules if body is not None}, unfinished)


def rule_problems(run):
    problems = []
    seen = set()
    for at, rule in enumerate(run.rules):
        path = "{}.rules[{}]".format(DRIVER, at)
        if rule.id == "":
            problems.append(path + ".id: 観点のidが空です")
        elif rule.id in seen:
            problems.append("{}.id: 前の観点と同じidです({})".format(path, rule.id))
        elif run.criteria is not None and not (is_safe_relative_path(rule.id) or is_absolute_path(rule.id)):
            problems.append("{}.id: 観点ファイルを指す相対パスか絶対パスではありません({})".format(path, rule.id))
        elif rule.help_uri is not None and not is_http_uri(rule.help_uri):
            problems.append("{}.helpUri: httpかhttpsのURIではありません({})".format(path, rule.help_uri))
        seen.add(rule.id)
    return problems


def finding_problems(run):
    known = {rule.id for rule in run.rules}
    problems = [
        "{}.results[{}].ruleId: tool.driver.rulesにありません({})".format(RUN, at, finding.rule_id)
        for at, finding in enumerate(run.findings)
        if finding.rule_id is not None and finding.rule_id not in known
    ]
    seen = set()
    for at, finding in enumerate(run.findings):
        if finding.guid in seen:
            problems.append("{}.results[{}].guid: 前の指摘と同じです".format(RUN, at))
        seen.add(finding.guid)
    return problems


def run_problems(run):
    uri = run.tool.information_uri
    problems = []
    if uri is not None and not is_http_uri(uri):
        problems.append("{}.informationUri: httpかhttpsのURIではありません({})".format(DRIVER, uri))
    problems += rule_problems(run)
    if run.criteria is not None:
        known = {rule.id for rule in run.rules}
        if not run.rules:
            problems.append(CRITERIA_PATH + ": 観点の無い実行に、観点フォルダの情報があります")
        problems += [
            "{}[{}].associatedRule.id: tool.driver.rulesにありません({})".format(NOTIFICATIONS, at, rule_id)
            for at, rule_id in enumerate(run.criteria.unfinished)
            if rule_id not in known
        ]
        if run.successful and run.criteria.unfinished:
            problems.append(INVOCATION + ".executionSuccessful: " + SUCCESSFUL_BUT_UNFINISHED)
    return problems + finding_problems(run)


@steps
def read_run(log):
    yield read_format_version(log)
    run = yield as_object((yield single(field(log, "runs"), "runs")), RUN)
    tool = yield as_object(field(run, "tool"), RUN + ".tool")
    driver = yield as_object(field(tool, "driver"), DRIVER)
    invocation = yield as_object((yield single(field(run, "invocations"), RUN + ".invocations")), INVOCATION)
    yield one_of(field(run, "columnKind"), ["utf16CodeUnits"], RUN + ".columnKind")
    bases = (yield optional(field(run, "originalUriBaseIds"), as_object, RUN + ".originalUriBaseIds")) or {}
    has_criteria = CRITERIA_BASE in bases
    read_rules = yield array_of(field(driver, "rules"), DRIVER + ".rules", read_rule, has_criteria)
    rules = [rule for rule, _ in read_rules]
    is_diff = STATE_BASES["before"] in bases
    entries = make_entries((yield array_of(field(run, "artifacts"), RUN + ".artifacts", read_entry, is_diff)))
    unfinished = yield read_unfinished(invocation, rules, has_criteria)
    guid = yield read_run_guid(run)
    tool = yield read_tool(driver)
    start, end, successful = yield read_times(invocation)
    criteria = yield read_criteria(bases, read_rules, unfinished)
    findings = yield array_of(field(run, "results"), RUN + ".results", read_finding, entries, rules)
    subject = (yield read_diff_subject(run, bases, entries)) if is_diff else read_paths_subject(entries)
    found = Run(guid, tool, start, end, successful, rules, criteria, entries.artifacts, findings, subject)
    problems = run_problems(found)
    return (yield Err("\n".join(problems))) if problems else found


@steps
def parse_run_log(text):
    log = yield as_object((yield parse_json(text, "結果ファイル")), "結果ファイル")
    return log, (yield read_run(log))


# 指摘の一覧。スナップショットの行が、今のファイルのどこにあるかを差分から求める

# 比べる手間の上限。1歩は、調べた位置1つか、一致した行1つにあたる。Node.js版と同じ数え方にして、打ち切る差分を揃える。
MAX_STEPS = 1000000
STEPS_PER_FRONTIER = 16


def start_after(previous, deletions):
    """編集を1つ足した時に、前の行のどこから比べ始めるかを返す。previousは、最も少ない削除の数と、削除の数ごとの着いた位置の組。"""
    if previous is None:
        return 0
    fewest, reached = previous
    at = deletions - fewest
    deleted = reached[at - 1] + 1 if 0 < at <= len(reached) else 0
    added = reached[at] if 0 <= at < len(reached) else -1
    return max(deleted, added)


def explore_frontiers(before, after):
    """両方の終わりに着くまで、編集の数を1つずつ増やして探す。手間が上限を超えたらNoneを返す。"""
    frontiers = []
    steps = 0
    while True:
        edits = len(frontiers)
        previous = frontiers[-1] if frontiers else None
        fewest = max(0, edits - len(after))
        reached = []
        steps += STEPS_PER_FRONTIER
        for deletions in range(fewest, min(edits, len(before)) + 1):
            if steps > MAX_STEPS:
                return None
            shift = edits - 2 * deletions
            start = start_after(previous, deletions)
            at = start
            while at < len(before) and at + shift < len(after) and before[at] == after[at + shift]:
                at += 1
            if at >= len(before) and at + shift >= len(after):
                return frontiers
            reached.append(at)
            steps += at - start + 1
        frontiers.append((fewest, reached))


def matching_pairs(before, after):
    """最短の編集で残る要素の、前と後の添字の組を返す。比べる手間が上限を超えれば空を返す。"""
    frontiers = explore_frontiers(before, after)
    if frontiers is None:
        return []
    pairs = []
    at = len(before)
    deletions = (len(frontiers) + len(before) - len(after)) // 2
    for edits in range(len(frontiers), -1, -1):
        previous = frontiers[edits - 1] if edits > 0 else None
        shift = edits - 2 * deletions
        start = start_after(previous, deletions)
        pairs.extend((kept, kept + shift) for kept in range(start, at))
        at = start
        if previous is not None:
            fewest, reached = previous
            index = deletions - fewest
            if not 0 <= index < len(reached) or reached[index] < start:
                deletions -= 1
                at = start - 1
    return pairs


@functools.lru_cache(maxsize=256)
def kept_lines(snapshot, current):
    """スナップショットの行ごとに、今のファイルの同じ行の添字を返す。残っていない行は-1になる。"""
    before, after = split_lines(snapshot), split_lines(current)
    kept = [-1] * len(before)
    prefix = 0
    while prefix < min(len(before), len(after)) and before[prefix] == after[prefix]:
        kept[prefix] = prefix
        prefix += 1
    in_before = set(before[prefix:])
    after_at = [at for at in range(prefix, len(after)) if after[at] in in_before]
    in_after = {after[at] for at in after_at}
    before_at = [at for at in range(prefix, len(before)) if before[at] in in_after]
    if before_at and after_at:
        for x, y in matching_pairs([before[at] for at in before_at], [after[at] for at in after_at]):
            kept[before_at[x]] = after_at[y]
    return kept


def line_anchor(snapshot, current, span):
    if snapshot == current:
        return span if span.end_line <= len(split_lines(snapshot)) else None
    kept = kept_lines(snapshot, current)[int(span.start_line) - 1 : int(span.end_line)]
    if not kept or kept[0] < 0 or kept != list(range(kept[0], kept[0] + len(kept))):
        return None
    return Span(kept[0] + 1, kept[0] + len(kept))


def holds_fix(current, span, lines):
    first = max(1, span.end_line - len(lines) + 1)
    return any(
        current[start - 1 : start - 1 + len(lines)] == lines for start in range(int(first), int(span.start_line) + 1)
    )


def anchor_json(snapshot, current, finding):
    if current is None:
        return {"kind": "deleted"}
    span = line_span(finding.region)
    anchor = line_anchor(snapshot, current, span)
    if anchor is None:
        return {"kind": "outdated"}
    if finding.fix is not None:
        original = split_lines(snapshot)[int(span.start_line) - 1 : int(span.end_line)]
        if finding.fix.lines != original and holds_fix(split_lines(current), anchor, finding.fix.lines):
            return {"kind": "outdated"}
    return {"kind": "current", "startLine": anchor.start_line, "endLine": anchor.end_line}


def workspace_file_of(run, path):
    if isinstance(run.subject, PathsSubject):
        return path
    after = run.subject.after
    return normalize_path(join_path(after.folder, path)) if isinstance(after, FolderState) else None


def finding_view(run, finding, currents):
    artifact = run.artifacts[finding.artifact]
    workspace_file = workspace_file_of(run, artifact.path)
    span = line_span(finding.region)
    fix = finding.fix
    return defined(
        guid=finding.guid,
        file=artifact.path,
        workspaceFile=workspace_file,
        startLine=span.start_line,
        endLine=span.end_line,
        criterion=finding.rule_id,
        level=finding.level,
        message=finding.message,
        state=state_of(finding.replies),
        reason=not_planned_reason(finding.replies),
        requiresAction=requires_action(finding),
        fix=None if fix is None else {"description": fix.description, "lines": fix.lines},
        replies=[reply_json(reply) for reply in finding.replies],
        anchor=None if workspace_file is None else anchor_json(artifact.contents, currents[workspace_file], finding),
    )


# 返信を足した結果ファイル。知らない項目と、前からある返信の書き方を保つ


def raw_replies_by_id(result):
    replies = raw_replies(result)
    items = replies if isinstance(replies, list) else []
    return {item["id"]: item for item in items if isinstance(item, dict) and isinstance(item.get("id"), str)}


def with_replies(result, replies):
    updated = {key: value for key, value in result.items() if key != "suppressions"}
    existing = result.get("suppressions", [])
    suppressions = [item for item in existing if not is_managed_suppression(item)] + suppressions_json(replies)
    if "suppressions" in result or suppressions:
        updated["suppressions"] = suppressions
    if not replies:
        return updated
    properties = result.get("properties")
    properties = properties if isinstance(properties, dict) else {}
    review_run = properties.get("reviewRun")
    review_run = review_run if isinstance(review_run, dict) else {}
    raw = raw_replies_by_id(result)
    written = [raw.get(reply.id) or reply_json(reply) for reply in replies]
    updated["properties"] = dict(properties, reviewRun=dict(review_run, replies=written))
    return updated


@steps
def add_reply(log, run, guid, new_reply):
    """返信を足した結果ファイルの文、実行、返信を返す。"""
    target = next((at for at, finding in enumerate(run.findings) if finding.guid == guid), None)
    if target is None:
        yield Err("guid: 結果ファイルにこの指摘がありません({})".format(guid))
    reply = make_reply(new_reply)
    if isinstance(reply, Err):
        _, problem = reply.error
        yield Err(problem)
    replies = yield append_reply(run.findings[target].replies, reply.value)
    findings = list(run.findings)
    findings[target] = findings[target]._replace(replies=replies)
    updated = run._replace(findings=findings)
    raw_run = log["runs"][0]
    results = [with_replies(result, finding.replies) for result, finding in zip(raw_run["results"], findings)]
    text = json_text(dict(log, runs=[dict(raw_run, results=results)])) + "\n"
    return text, updated, reply.value


# ファイル。パスは、ワークスペースからの相対パスか絶対パスで渡す

WINDOWS = os.name == "nt"
ROOT = re.compile(r"//[^/]+/[^/]+(?:/|\Z)|(?:[A-Za-z]:)?/" if WINDOWS else "/")
RENAME_ATTEMPTS = 20
RENAME_RETRY_SECONDS = 0.01
MAX_LINKS = 40
LOCK_WAIT_MS = 30000
LOCK_RETRY_SECONDS = 0.02
LOCK_DENIED_ATTEMPTS = 20
SHARING_VIOLATION = 32
# Windowsの、名前の形が正しくないという誤り。Node.jsと同じく、ファイルが無い時と同じに扱う
MISSING_CODES = {123, 161}
LOCK_TIMED_OUT = "他のプロセスの返信が終わるのを待ちましたが、順番が来ませんでした。少し待ってから、もう一度実行してください"
NOT_WORKSPACE_PATH = "ワークスペース内を指す相対パスではありません"
SKIPPED_FOLDERS = {".git", ".svn", ".hg", "node_modules"}


class AccessFailed(NamedTuple):
    path: str
    detail: str


def slashed(path):
    return path.replace("\\", "/") if WINDOWS else path


def split_root(path):
    found = ROOT.match(path)
    return found.group().rstrip("/") + "/", [segment for segment in path[found.end() :].split("/") if segment != ""]


def folded(text):
    return text.lower() if WINDOWS else text


def resolve(cwd, path):
    """作業フォルダから見たパスを、根と、その下の名前の並びにする。ファイルシステムは見ない。"""
    root, base = split_root(slashed(cwd) + "/")
    text = slashed(path)
    if WINDOWS and re.match("[A-Za-z]:(?!/)", text):
        text = text[2:] if folded(root).startswith(folded(text[:2])) else text[:2] + "/" + text[2:]
    if ROOT.match(text):
        found, segments = split_root(text)
        root, base = (root if found == "/" else found), []
    else:
        segments = text.split("/")
    names = list(base)
    for segment in segments:
        if segment == "..":
            names = names[:-1]
        elif segment not in ("", "."):
            names.append(segment)
    return root, names


def workspace_path(cwd, path):
    base_root, base = resolve(cwd, "")
    root, names = resolve(cwd, path)
    if folded(root) != folded(base_root):
        return normalize_path(root + "/".join(names))
    shared = 0
    while shared < min(len(base), len(names)) and folded(base[shared]) == folded(names[shared]):
        shared += 1
    return normalize_path("/".join([".."] * (len(base) - shared) + names[shared:]))


def input_path(cwd, path):
    inside = workspace_path(cwd, path)
    if inside.split("/")[0] != ".." and not is_absolute_path(inside):
        return inside
    root, names = resolve(cwd, path)
    return normalize_path(root + "/".join(names))


def native_path(cwd, path):
    """OSに渡すパスを作る。Windowsでは260文字を超えるパスも、POSIXではロケールによらずUTF-8のパスも扱えるようにする。"""
    root, names = resolve(cwd, path)
    full = root + "/".join(names)
    if not WINDOWS:
        return full.encode("utf-8", "surrogatepass")
    backslashed = full.replace("/", "\\")
    return "\\\\?\\UNC" + backslashed[1:] if backslashed.startswith("\\\\") else "\\\\?\\" + backslashed


def is_missing(error):
    return isinstance(error, FileNotFoundError) or getattr(error, "winerror", None) in MISSING_CODES


def path_exists(path):
    try:
        os.stat(path)
        return True
    except OSError as error:
        if is_missing(error):
            return False
        raise


def real_path(path):
    """リンクを全てたどった後のパスを返す。調べられなければOSErrorを投げる。
    Windowsのrealpathは、先の無いリンクの先を、リンクも短い名前も残したまま返すので、変わらなくなるまで繰り返す。
    realpathは、循環するリンクや権限の無いフォルダでも誤りにしないので、存在する一番近い親までを調べる。Windowsは、循環するリンクの下のパスを、ただ無いとだけ返す。"""
    for _ in range(MAX_LINKS):
        real = os.path.realpath(path)
        if real == path:
            break
        path = real
    nearest = path
    while not path_exists(nearest) and os.path.dirname(nearest) != nearest:
        nearest = os.path.dirname(nearest)
    return path


def real_path_inside(cwd, path):
    """リンクをたどった先の、ワークスペースからの相対パスを返す。外ならNoneを返す。まだ無いパスは、存在する一番近い親の先で決まる。"""
    root, real = (real_path(native_path(cwd, given)) for given in ("", path))
    separator = os.sep if WINDOWS else os.fsencode(os.sep)
    folder = root.rstrip(separator) + separator
    if not os.path.normcase(real.rstrip(separator) + separator).startswith(os.path.normcase(folder)):
        return None
    inside = real[len(folder) :]
    return inside if WINDOWS else inside.decode("utf-8", "replace")


def locate_path(cwd, path, written):
    """渡されたパスを、ワークスペースの中なら相対パスにする。書かれたパスで中でなければ、リンクと短い名前をたどった実際の場所で見る。
    外か、実際の場所を調べられなければ、writtenの書き方で返す。"""
    inside = workspace_path(cwd, path)
    if is_workspace_path(inside):
        return inside
    try:
        real = real_path_inside(cwd, path)
    except (OSError, ValueError):
        real = None
    return written(cwd, path) if real is None else normalize_path(real)


def in_workspace(cwd, path):
    if not is_workspace_path(path):
        return NOT_WORKSPACE_PATH
    return None if real_path_inside(cwd, path) is not None else "ワークスペースの外を指すリンクを通るパスです"


def anywhere(_cwd, path):
    return None if is_workspace_path(path) or is_absolute_path(path) else NOT_WORKSPACE_PATH


def access(cwd, path, refusal, run):
    """refusalは、パスを読み書きしてよければNoneを、だめなら理由を返す関数で、in_workspaceかanywhereを渡す。"""
    try:
        refused = refusal(cwd, path)
        return Ok(run()) if refused is None else Err(AccessFailed(path, refused))
    except (OSError, ValueError) as error:
        return Err(AccessFailed(path, "{}: {}".format(type(error).__name__, error)))


def exists(cwd, path, refusal=in_workspace):
    return access(cwd, path, refusal, lambda: path_exists(native_path(cwd, path)))


def read_bytes(cwd, path, refusal=in_workspace):
    def run():
        with open(native_path(cwd, path), "rb") as file:
            return file.read()

    return access(cwd, path, refusal, run)


def entry_type(entry):
    info = entry.stat(follow_symlinks=False)
    if getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        return "other"
    return "file" if stat.S_ISREG(info.st_mode) else "directory" if stat.S_ISDIR(info.st_mode) else "other"


def list_folder(cwd, path):
    def run():
        try:
            with os.scandir(native_path(cwd, path)) as entries:
                return [
                    (entry.name if WINDOWS else entry.name.decode("utf-8", "replace"), entry_type(entry))
                    for entry in entries
                ]
        except OSError as error:
            if is_missing(error):
                return []
            raise

    return access(cwd, path, in_workspace, run)


def rename_over(source, target):
    for attempt in range(1, RENAME_ATTEMPTS + 1):
        try:
            os.replace(source, target)
            return
        except PermissionError:
            if attempt == RENAME_ATTEMPTS:
                raise
            time.sleep(RENAME_RETRY_SECONDS * attempt)


def replace_file(cwd, path, data):
    """一時ファイルに書いてから名前を変え、読む側から書きかけのファイルが見えないようにする。"""

    def run():
        target = native_path(cwd, path)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        suffix = ".{}.tmp".format(os.urandom(6).hex())
        temporary = target + (suffix if WINDOWS else suffix.encode("ascii"))
        try:
            with open(temporary, "wb") as file:
                file.write(data)
            rename_over(temporary, target)
        except OSError:
            if os.path.exists(temporary):
                os.remove(temporary)
            raise

    return access(cwd, path, in_workspace, run)


# 同じ結果ファイルへの返信を、プロセスをまたいで1つずつ行うための排他。
# OSの排他なので、持ち主のプロセスが強制終了しても外れる。Node.jsとPowerShellの実装と同じファイルを使う。


def open_windows_lock(path):
    """他のプロセスが開けず、閉じると消えるファイルを開いて、閉じる関数を返す。"""
    import ctypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateFileW.restype = ctypes.c_void_p
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    read_write_delete = 0xC0010000
    open_always = 4
    delete_on_close = 0x04000000
    handle = kernel32.CreateFileW(path, read_write_delete, 0, None, open_always, delete_on_close, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    return lambda: kernel32.CloseHandle(handle)


def open_posix_lock(path):
    """flockを取って、ファイルを消してから外す関数を返す。取る前に前の持ち主がファイルを消していれば、Noneを返す。"""
    import fcntl

    descriptor = os.open(path, os.O_RDWR | os.O_CREAT, 0o666)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        is_current = os.path.samestat(os.fstat(descriptor), os.stat(path))
    except FileNotFoundError:
        is_current = False
    except OSError:
        os.close(descriptor)
        raise
    if not is_current:
        os.close(descriptor)
        return None

    def release():
        try:
            os.remove(path)
        finally:
            os.close(descriptor)

    return release


def is_lock_held(error):
    return isinstance(error, BlockingIOError) or getattr(error, "winerror", None) == SHARING_VIOLATION


def acquire_lock(path):
    """外す関数を返す。順番が来なければNoneを返す。Windowsは、他のプロセスが閉じている途中のファイルに、権限が無いという誤りを返す。"""
    deadline = time.monotonic() + LOCK_WAIT_MS / 1000
    denials = 0
    while True:
        try:
            release = (open_windows_lock if WINDOWS else open_posix_lock)(path)
            if release is not None:
                return release
            denials = 0
        except FileNotFoundError:
            # 前の持ち主がファイルを消す瞬間と重なると、フォルダがあっても、作れずにファイルが無いという誤りになることがある。
            if WINDOWS or not os.path.isdir(os.path.dirname(path)):
                raise
            denials = 0
        except OSError as error:
            is_denied = isinstance(error, PermissionError) and not is_lock_held(error)
            denials = denials + 1 if is_denied else 0
            if denials >= LOCK_DENIED_ATTEMPTS or not (is_denied or is_lock_held(error)):
                raise
        if time.monotonic() >= deadline:
            return None
        time.sleep(LOCK_RETRY_SECONDS)


@steps
def with_result_lock(cwd, given, run):
    """結果ファイルの実体のパスをrunに渡す。リンクや短い名前のように、別の書き方で同じファイルを指しても、同じ排他になる。"""
    file = yield access(cwd, given, in_workspace, lambda: normalize_path(real_path_inside(cwd, given)))
    suffix = ".reviewdesk-lock"
    path = native_path(cwd, file) + (suffix if WINDOWS else suffix.encode("ascii"))
    release = yield access(cwd, file, in_workspace, lambda: acquire_lock(path))
    if release is None:
        yield Err(AccessFailed(file, LOCK_TIMED_OUT))
    try:
        result = run(file)
    finally:
        release()
    return (yield result)


class Unreadable(NamedTuple):
    kind: str
    detail: str


def read_file_text(cwd, path, refusal):
    """中身の文か、読めない理由のUnreadableを返す。"""
    found = exists(cwd, path, refusal)
    data = read_bytes(cwd, path, refusal) if found == Ok(True) else found
    if isinstance(data, Err):
        return Unreadable("unreadable", data.error.detail)
    if data.value is False:
        return Unreadable("missing", "")
    if b"\0" in data.value:
        return Unreadable("binary", "")
    text = decode_text(data.value)
    return text.value if isinstance(text, Ok) else Unreadable("undecodable", text.error)


def read_input_text(cwd, path, label):
    text = read_file_text(cwd, path, anywhere)
    if not isinstance(text, Unreadable):
        return Ok(text)
    problems = {
        "missing": label + "がありません",
        "binary": label + "がバイナリです",
        "undecodable": text.detail,
        "unreadable": "{}を読み込めません({})".format(label, text.detail),
    }
    return fail(path, problems[text.kind])


# 指摘ファイルと対象を読んで確かめる


class Problems(NamedTuple):
    errors: list


class DiffInput(NamedTuple):
    diff_file: str
    changes_file: str
    extracted: dict


class FindingsInput(NamedTuple):
    files: list
    unfinished: list


class ResolvedDiff(NamedTuple):
    spec: DiffSpec
    folders: dict
    changes_file: str
    changed_lines: dict


class Loaded(NamedTuple):
    drafts: list
    criteria: object


def or_invalid(checked):
    return checked if isinstance(checked, Ok) else Err(Problems(checked.error))


@steps
def each(items, read, *args):
    found = []
    for item in items:
        found.append((yield read(*args, item)))
    return found


STATE_NAMES = {"before": "変更前の状態", "after": "変更後の状態"}


@steps
def target_type(cwd, path):
    if path == "":
        return "directory"
    folder, _, name = path.rpartition("/")
    found = dict((yield list_folder(cwd, folder))).get(name)
    if found != "other":
        return found
    if not (yield exists(cwd, path)):
        return None
    return "directory" if os.path.isdir(native_path(cwd, path)) else "file"


@steps
def checked_targets(cwd, targets):
    normalized = unique(normalize_path(target) for target in targets)
    outside = [path for path in normalized if not is_workspace_path(path)]
    if outside:
        yield Err("ワークスペース内の相対パスで指定してください: " + ", ".join(outside))
    types = yield each(normalized, target_type, cwd)
    missing = [path for path, found in zip(normalized, types) if found is None]
    if missing:
        yield Err("見つかりません: " + ", ".join(missing))
    targets = [
        Target(path, found == "directory")
        for path, found in zip(normalized, types)
        if not any(other != path and is_within(path, other) for other in normalized)
    ]
    return sorted(targets, key=lambda target: utf16_key(target.path))


def refusal_of(spec, side):
    """リビジョンから取り出したフォルダはどこにあってもよく、フォルダの状態はワークスペースの中に限る。"""
    return in_workspace if side is None or isinstance(spec.states[side], FolderState) else anywhere


@steps
def missing_changes(cwd, spec, folders, changes_file):
    missing = []
    for at, change in enumerate(spec.changes):
        for side in SIDES:
            path = getattr(change, side)
            if path is not None and not (yield exists(cwd, join_path(folders[side], path), refusal_of(spec, side))):
                missing.append(
                    "{}: changes[{}].{}: {}にありません({})".format(changes_file, at, side, STATE_NAMES[side], path)
                )
    return missing


def read_patch(text, diff_file):
    if isinstance(text, Err):
        return Err([text.error])
    patch = parse_patch(text.value)
    if isinstance(patch, Err):
        return Err(["{}: {}".format(diff_file, error) for error in patch.error])
    return patch


def describe_pair(before, after):
    if before == after:
        return "{}の変更".format(after)
    if before is None:
        return "追加した{}(added)".format(after)
    return "削除した{}(deleted)".format(before) if after is None else "{}から{}への変更(renamedかcopied)".format(before, after)


def listed_files(changes, files):
    """差分に出た物と変更の一覧の物の組と、一覧に無いか変更の種類が違う物を返す。

    SVNは、追加と削除も両側に同じパスを書き、名前の変更では元のファイルの削除も書く。
    """
    by_after = {change.after: change for change in changes}
    by_pair = {(change.before, change.after): change for change in changes}
    by_gone = {change.before: change for change in changes if change.status in ("deleted", "renamed")}
    listed = []
    unlisted = []
    for file in files:
        before, after = file.before, file.after
        if before == after:
            change = by_after.get(after) or by_gone.get(before)
        else:
            change = by_pair.get((before, after))
        if change is None:
            unlisted.append(describe_pair(before, after))
        else:
            listed.append((file, change))
    return listed, unique(unlisted)


def stale_lines(cwd, spec, folders, listed, diff_file):
    stale = []
    for file, change in listed:
        for side in SIDES:
            path = getattr(change, side)
            if path is None:
                continue
            target = join_path(folders[side], path)
            text = read_file_text(cwd, target, refusal_of(spec, side))
            line = None if isinstance(text, Unreadable) else differing_line(file.blocks[side], text)
            if line is not None:
                stale.append(
                    "{}: {}の{}行目が、{}のファイル({})と違います。差分を作った後にファイルが変わったなら、"
                    "差分を作り直して、指摘の行を確かめ直してください。"
                    "作り直しても違うなら、そのファイルを差分と変更の一覧から外してください".format(
                        diff_file, path, number_text(line), STATE_NAMES[side], target
                    )
                )
    return stale


@steps
def resolve_diff(cwd, diff):
    spec_text = read_input_text(cwd, diff.changes_file, "変更の一覧")
    diff_text = read_input_text(cwd, diff.diff_file, "差分")
    is_spec_read = isinstance(spec_text, Ok)
    spec = parse_diff_spec(spec_text.value, diff.changes_file) if is_spec_read else Err([spec_text.error])
    patch = read_patch(diff_text, diff.diff_file)
    _, errors = separate([spec, patch])
    if errors:
        return Err(flat(errors))
    folders = resolve_diff_folders(spec.value, diff.extracted)
    if isinstance(folders, Err):
        return folders
    listed, unlisted = listed_files(spec.value.changes, patch.value.files)
    errors = [
        "{}: {}が、{}の変更の一覧にありません。差分のパスは、それぞれの状態のフォルダからの相対パスにしてください".format(
            diff.diff_file, pair, diff.changes_file
        )
        for pair in unlisted
    ]
    errors += yield missing_changes(cwd, spec.value, folders.value, diff.changes_file)
    errors = errors or stale_lines(cwd, spec.value, folders.value, listed, diff.diff_file)
    return Err(errors) if errors else Ok(ResolvedDiff(spec.value, folders.value, diff.changes_file, patch.value.changed))


@steps
def resolve_subject(cwd, subject):
    """対象のパスの一覧か、差分を返す。"""
    if isinstance(subject, DiffInput):
        return (yield resolve_diff(cwd, subject))
    return Ok((yield checked_targets(cwd, subject)))


def load_findings_file(cwd, identify, file):
    text = read_input_text(cwd, file, "指摘ファイル")
    return parse_findings_file(text.value, file, identify) if isinstance(text, Ok) else Err([text.error])


def load_criterion(cwd, criterion):
    text = read_input_text(cwd, criterion.file, "観点ファイル")
    return map_ok(
        text, lambda markdown: (extract_rule(criterion.file, markdown, criterion.title), markdown, criterion.completed)
    )


def load_findings(cwd, findings):
    def identify(path):
        return locate_path(cwd, path, input_path)

    files = collect([load_findings_file(cwd, identify, file) for file in findings.files])
    if isinstance(files, Err):
        return Err(flat(files.error))
    combined = combine_findings(files.value, findings.unfinished, identify)
    if isinstance(combined, Err):
        return combined
    drafts, criteria = combined.value
    if criteria is None:
        return Ok(Loaded(drafts, None))
    return map_ok(collect([load_criterion(cwd, criterion) for criterion in criteria]), lambda loaded: Loaded(drafts, loaded))


def snapshot_problem(need, text):
    where = "{}の{}".format("ワークスペース" if need.side is None else STATE_NAMES[need.side], need.path)
    problems = {
        "missing": "{}がありません({})".format(where, need.file),
        "binary": where + "はバイナリなので、スナップショットを取れません",
        "undecodable": "{}に{}".format(where, text.detail),
        "unreadable": "{}をファイルとして読み込めません({}): {}".format(where, need.file, text.detail),
    }
    return ["{}: {}".format(source, problems[text.kind]) for source in need.sources]


def take_snapshots(cwd, subject, drafts):
    diff = subject if isinstance(subject, ResolvedDiff) else None
    unchanged = flat(outside_changed_lines(diff.changed_lines, draft) for draft in drafts) if diff else []
    if unchanged:
        return Err(unchanged)
    plan = plan_artifacts(drafts, diff)
    texts = [read_file_text(cwd, need.file, refusal_of(diff and diff.spec, need.side)) for need in plan.needs]
    unreadable = flat(
        snapshot_problem(need, text) for need, text in zip(plan.needs, texts) if isinstance(text, Unreadable)
    )
    if unreadable:
        return Err(unreadable)
    outside = flat(outside_snapshot(draft, texts[at]) for draft, at in zip(drafts, plan.finding_at))
    artifacts = [Artifact(need.side, need.path, text) for need, text in zip(plan.needs, texts)]
    return Err(outside) if outside else Ok((plan, artifacts))


@steps
def prepare_run(cwd, subject_input, findings_input):
    subject = yield resolve_subject(cwd, subject_input)
    loaded = load_findings(cwd, findings_input)
    _, errors = separate([subject, loaded])
    if errors:
        yield or_invalid(Err(flat(errors)))
    plan, artifacts = yield or_invalid(take_snapshots(cwd, subject.value, loaded.value.drafts))
    return subject.value, loaded.value, plan, artifacts


# コマンド


class ValidateRequest(NamedTuple):
    subject: object
    findings: object


class SaveRequest(NamedTuple):
    subject: object
    findings: FindingsInput
    history: str
    start_time: object


class ReplyRequest(NamedTuple):
    result: str
    guid: str
    author: str
    action: str
    text: str


@steps
def validate(cwd, request):
    if request.subject is None:
        drafts = (yield or_invalid(load_findings(cwd, request.findings))).drafts
    elif request.findings is None:
        yield or_invalid((yield resolve_subject(cwd, request.subject)))
        drafts = []
    else:
        _, loaded, _, _ = yield prepare_run(cwd, request.subject, request.findings)
        drafts = loaded.drafts
    return {"ok": True, "findings": len(drafts)}


def checked_history(path):
    folder = normalize_path(path)
    if is_safe_relative_path(folder):
        return Ok(folder)
    return Err("--historyにはワークスペース内のフォルダを相対パスで指定してください({})".format(path))


def checked_start_time(text, now):
    millis = utc_millis(text)
    if millis is None:
        return Err("--start-timeが{}({})".format(UTC_DATE_TIME_EXPECTED, text))
    return Ok(millis) if millis <= now else Err("--start-timeが現在時刻より後です({})".format(text))


@steps
def walk(cwd, folder):
    found = []
    for name, kind in (yield list_folder(cwd, folder)):
        path = join_path(folder, name)
        if kind == "directory" and name not in SKIPPED_FOLDERS:
            found += yield walk(cwd, path)
        elif kind == "file" and "\\" not in name:
            found.append(path)
    return found


@steps
def reviewed_files(cwd, targets, history):
    files = []
    for target in targets:
        files += (yield walk(cwd, target.path)) if target.directory else [target.path]
    return [path for path in files if is_safe_relative_path(path) and not is_within(path, history)]


def assemble(subject, loaded, plan, artifacts, files, start_time, end_time):
    findings = [
        Finding(uuid_from_bytes(os.urandom(16)), draft.rule_id, draft.level, draft.message, at, draft.region, draft.fix)
        for draft, at in zip(loaded.drafts, plan.finding_at)
    ]
    rules = [] if loaded.criteria is None else [rule for rule, _, _ in loaded.criteria]
    unfinished = [] if loaded.criteria is None else [rule.id for rule, _, completed in loaded.criteria if not completed]
    documents = None if loaded.criteria is None else {rule.id: markdown for rule, markdown, _ in loaded.criteria}
    if isinstance(subject, ResolvedDiff):
        states, changes = subject.spec
        reviewed = DiffSubject(states["before"], states["after"], sort_changes(changes), plan.pairs)
    else:
        reviewed = PathsSubject(subject, utf16_sorted(set(files)))
    return Run(
        guid=uuid_from_bytes(os.urandom(16)),
        tool=Tool("reviewdesk", VERSION),
        start_time=start_time,
        end_time=end_time,
        successful=not unfinished,
        rules=rules,
        criteria=None if documents is None else Criteria("", documents, unfinished),
        artifacts=artifacts,
        findings=findings,
        subject=reviewed,
    )


@steps
def new_result_file(cwd, history, millis):
    stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(millis // 1000))
    for _ in range(16):
        file = "{}/{}-{}.reviewdesk.sarif".format(history, stamp, os.urandom(2).hex())
        if not (yield exists(cwd, file)):
            return file
    yield Err(AccessFailed(history, "新しい実行IDを決められませんでした"))


@steps
def save(cwd, request):
    history = yield checked_history(request.history)
    now = time.time_ns() // 1000000
    end_time = iso_text(now)
    start_time = end_time if request.start_time is None else request.start_time
    started = yield checked_start_time(start_time, now)
    subject, loaded, plan, artifacts = yield prepare_run(cwd, request.subject, request.findings)
    files = [] if isinstance(subject, ResolvedDiff) else (yield reviewed_files(cwd, subject, history))
    run = assemble(subject, loaded, plan, artifacts, files, start_time, end_time)
    file = yield new_result_file(cwd, history, started)
    yield replace_file(cwd, file, render_sarif(run).encode("utf-8"))
    return {"ok": True, "resultFile": file, "successful": run.successful, "findings": len(run.findings)}


@steps
def read_result(cwd, file):
    text = decode_text((yield read_bytes(cwd, file)))
    parsed = parse_run_log(text.value) if isinstance(text, Ok) else text
    if isinstance(parsed, Err):
        yield Err("{}を結果ファイルとして読み込めません: {}".format(file, parsed.error))
    return text.value, parsed.value


@steps
def read_current(cwd, file):
    if not (yield exists(cwd, file)):
        return None
    text = decode_text((yield read_bytes(cwd, file)))
    return text.value if isinstance(text, Ok) else None


@steps
def reviewed_folder(cwd, file, reviewed):
    """レビューしたファイルがあるフォルダを、作業ディレクトリ、結果ファイルに近い順のフォルダの順に探す。"""
    parents = file.split("/")[:-1]
    for folder in ["", *("/".join(parents[:end]) for end in range(len(parents), 0, -1))]:
        for path in reviewed:
            if (yield exists(cwd, join_path(folder, path))):
                return folder
    return ""


@steps
def list_findings(cwd, file):
    _, (_, run) = yield read_result(cwd, file)
    files = unique(workspace_file_of(run, run.artifacts[finding.artifact].path) for finding in run.findings)
    currents = {}
    for path in files:
        if path is not None:
            currents[path] = yield read_current(cwd, path)
    folder = yield reviewed_folder(cwd, file, currents)
    if folder != "":
        yield Err(
            "レビューしたファイルが、作業ディレクトリに1つも無く、{0}にあります。{0}を作業ディレクトリにして実行し直してください".format(folder)
        )
    views = [finding_view(run, finding, currents) for finding in run.findings]
    return {"ok": True, "resultFile": file, "open": open_count(run), "findings": views}


@steps
def write_reply(cwd, request, file):
    """返信を足して書く。書く前に他の返信が書き込まれていれば、読むところからやり直す。"""
    reply_id = uuid_from_bytes(os.urandom(16))
    text, (log, run) = yield read_result(cwd, file)
    while True:
        now = iso_text(time.time_ns() // 1000000)
        new_reply = NewReply(reply_id, now, request.author, "agent", request.action, request.text)
        added = add_reply(log, run, request.guid, new_reply)
        if isinstance(added, Err):
            yield Err("{}に返信を書き込めません: {}".format(file, added.error))
        latest, (log, run) = yield read_result(cwd, file)
        if latest == text:
            break
        text = latest
    written, updated, reply = added.value
    yield replace_file(cwd, file, written.encode("utf-8"))
    return {
        "ok": True,
        "resultFile": request.result,
        "open": open_count(updated),
        "guid": request.guid,
        "reply": reply_json(reply),
    }


def reply_to_finding(cwd, request):
    return with_result_lock(cwd, request.result, lambda file: write_reply(cwd, request, file))


# コマンドの引数

USAGE = """使い方:
  reviewdesk validate [--target <パス>...] [--diff <差分> --changes <変更一覧> [--before-dir <フォルダ>] [--after-dir <フォルダ>]] [--findings <指摘JSON>...] [--unfinished-criterion <観点ファイル>...]
  reviewdesk save (--target <パス>... | --diff <差分> --changes <変更一覧> [--before-dir <フォルダ>] [--after-dir <フォルダ>]) [--findings <指摘JSON>...] [--unfinished-criterion <観点ファイル>...] [--history <履歴フォルダ>] [--start-time <UTC日時>]
  reviewdesk findings --result <結果ファイル>
  reviewdesk reply --result <結果ファイル> --finding <指摘のguid> --author <エージェント名> [--state open|completed] --message <文>"""

DIFF_OPTIONS = ["diff", "changes", "before-dir", "after-dir"]
MULTIPLE_OPTIONS = ["target", "findings", "unfinished-criterion"]
VALIDATE_OPTIONS = ["target", *DIFF_OPTIONS, "findings", "unfinished-criterion"]
SAVE_OPTIONS = [*VALIDATE_OPTIONS, "history", "start-time"]
REPLY_OPTIONS = ["result", "finding", "author", "state", "message"]
NO_RESULT = "--resultで結果ファイルを指定してください"


def option_named(text, allowed):
    return text[2:] if text.startswith("--") and text[2:] in allowed else None


def read_token(args, at, allowed):
    """at番目からのオプションの名前、値、使った引数の数を返す。"""
    arg = args[at]
    if not arg.startswith("--"):
        return Err("位置引数は使えません。値の前にオプションの名前を書いてください({})".format(arg))
    name, equals, value = arg.partition("=")
    option = option_named(name, allowed)
    if option is None:
        return Err("このサブコマンドに無いオプションです({})".format(name))
    if equals:
        return Ok((option, value, 1))
    if at + 1 >= len(args) or option_named(args[at + 1], allowed) is not None:
        return Err(name + "の値がありません")
    return Ok((option, args[at + 1], 2))


@steps
def parse_options(args, allowed):
    options = {}
    at = 0
    while at < len(args):
        option, value, length = yield read_token(args, at, allowed)
        if value == "":
            yield Err("--{}の値が空です".format(option))
        if option in options and option not in MULTIPLE_OPTIONS:
            yield Err("--{}は1回だけ指定できます".format(option))
        options.setdefault(option, []).append(value)
        at += length
    return options


def value_of(options, option):
    return options[option][0] if option in options else None


@steps
def read_subject(options, cwd):
    targets = options.get("target", [])
    if not any(option in options for option in DIFF_OPTIONS):
        return [locate_path(cwd, target, workspace_path) for target in targets] or None
    if targets:
        yield Err("--targetと、差分のオプション(--diff、--changes、--before-dir、--after-dir)は同時に指定できません")
    if "diff" not in options or "changes" not in options:
        yield Err("差分のレビューでは、--diffと--changesの両方を指定してください")
    paths = {option: locate_path(cwd, options[option][0], input_path) for option in DIFF_OPTIONS if option in options}
    extracted = {side: paths.get(side + "-dir") for side in SIDES}
    return DiffInput(paths["diff"], paths["changes"], extracted)


def read_findings_input(options, cwd):
    files = [locate_path(cwd, file, input_path) for file in options.get("findings", [])]
    unfinished = [locate_path(cwd, file, input_path) for file in options.get("unfinished-criterion", [])]
    return FindingsInput(files, unfinished) if files or unfinished else None


@steps
def validate_request(options, cwd):
    subject = yield read_subject(options, cwd)
    findings = read_findings_input(options, cwd)
    if subject is None and findings is None:
        yield Err("検証する物を、--findings、--target、--diffと--changesの組のどれかで指定してください")
    return ValidateRequest(subject, findings)


@steps
def save_request(options, cwd):
    subject = yield read_subject(options, cwd)
    findings = read_findings_input(options, cwd)
    if subject is None:
        yield Err("レビューの対象を、--targetか、--diffと--changesの組で指定してください")
    if findings is None:
        yield Err("--findingsか--unfinished-criterionを1つ以上指定してください")
    history = value_of(options, "history")
    folder = ".review-history" if history is None else locate_path(cwd, history, workspace_path)
    return SaveRequest(subject, findings, folder, value_of(options, "start-time"))


def findings_request(options, cwd):
    result = value_of(options, "result")
    return Err(NO_RESULT) if result is None else Ok(locate_path(cwd, result, workspace_path))


@steps
def reply_request(options, cwd):
    result, guid, author, state, text = (value_of(options, option) for option in REPLY_OPTIONS)
    if result is None:
        yield Err(NO_RESULT)
    if guid is None:
        yield Err("--findingで返信する指摘のguidを指定してください")
    if author is None:
        yield Err("--authorでエージェントの名前を指定してください")
    if state not in (None, *FINDING_STATES):
        yield Err("--stateはopenかcompletedのどちらかです({})".format(state))
    if text is None:
        yield Err("--messageで返信の文を指定してください")
    if is_blank(text):
        yield Err("--messageに返信の文を書いてください")
    return ReplyRequest(locate_path(cwd, result, workspace_path), guid, author, STATE_ACTIONS[state], text)


COMMANDS = {
    "validate": (VALIDATE_OPTIONS, validate_request, validate),
    "save": (SAVE_OPTIONS, save_request, save),
    "findings": (["result"], findings_request, list_findings),
    "reply": (REPLY_OPTIONS, reply_request, reply_to_finding),
}


def explain(error):
    if isinstance(error, AccessFailed):
        return "{}を読み書きできません: {}".format(error.path, error.detail)
    if isinstance(error, Problems):
        return "\n".join(["誤りがあります。直してから、もう一度同じコマンドを実行してください:", *error.errors])
    return error


@steps
def read_command(argv, cwd):
    """コマンドの関数と、確かめた引数を返す。"""
    name = argv[0] if argv else ""
    if name not in COMMANDS:
        yield Err("サブコマンドを指定してください" if name == "" else "不明なサブコマンドです({})".format(name))
    allowed, read_request, run = COMMANDS[name]
    options = yield parse_options(argv[1:], allowed)
    return run, (yield read_request(options, cwd))


def main(argv, cwd):
    """終了コードと、JSONで書き出す値を返す。"""
    command = read_command(argv, cwd)
    if isinstance(command, Err):
        return 2, {"ok": False, "error": "{}\n{}".format(command.error, USAGE)}
    run, request = command.value
    result = run(cwd, request)
    return (0, result.value) if isinstance(result, Ok) else (1, {"ok": False, "error": explain(result.error)})


def text_from_system(text):
    return text if WINDOWS else os.fsencode(text).decode("utf-8", "replace")


if __name__ == "__main__":
    try:
        exit_code, output = main([text_from_system(arg) for arg in sys.argv[1:]], text_from_system(os.getcwd()))
    except Exception as unexpected:
        exit_code, output = 1, {"ok": False, "error": "{}: {}".format(type(unexpected).__name__, unexpected)}
    sys.stdout.buffer.write((json_text(output) + "\n").encode("utf-8"))
    sys.stdout.flush()
    sys.exit(exit_code)
