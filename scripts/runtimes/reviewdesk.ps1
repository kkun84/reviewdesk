# Reviewdeskの結果ファイルを検証、保存、読み取り、返信するスクリプト。Windows PowerShell 5.1とPowerShell 7以降で動く。
#
# nodeがあればreviewdesk.mjsを動かし、無ければこのファイルの実装で動く。
# 基準はsrc/のTypeScriptの実装で、scripts/runtimes-contract.test.tsが、同じ入力に同じ結果を返すことを確かめる。
# 失敗は例外にせず、Reader.Failureの値で運ぶ。読み取りは最初の失敗で止まり、その後の読み取りは何もせずに$nullを返す。
# ファイルを読み書きするのは、Storeと、それを受け取るクラスだけである。
#
# PowerShellの-ceqは、文化圏の規則で見えない文字を無視して比べる。文字列は[object]::EqualsかOrdinalの比較で比べる。

class Failures {
    # 利用者に直してもらう誤りの一覧。
    [object[]]$Errors
    Failures([object[]]$errors) { $this.Errors = $errors }
}

class AccessFailed {
    [string]$Path
    [string]$Detail
    AccessFailed([string]$path, [string]$detail) { $this.Path = $path; $this.Detail = $detail }
}

class Missing { }

class Text {
    static [char[]]$Spaces = [char[]](9..13 + 32, 0xA0, 0x1680 + 0x2000..0x200A + 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF)
    static [regex]$LineBreak = [regex]::new('\r\n|\r|\n')
    static [Text.UTF8Encoding]$Utf8 = [Text.UTF8Encoding]::new($false, $true)
    static [Globalization.CultureInfo]$Invariant = [Globalization.CultureInfo]::InvariantCulture
    static [string]$NotUtf8 = 'UTF-8として読めないバイト列があります'

    static [bool] Same([object]$left, [object]$right) { return [object]::Equals($left, $right) }

    static [bool] Starts([string]$text, [string]$head) { return $text.StartsWith($head, [StringComparison]::Ordinal) }

    static [bool] Ends([string]$text, [string]$tail) { return $text.EndsWith($tail, [StringComparison]::Ordinal) }

    static [string] Trim([string]$text) { return $text.Trim([Text]::Spaces) }

    static [object] Lines([string]$text) { return [Text]::LineBreak.Split($text) }

    static [bool] IsOneOf([object]$text, [string[]]$choices) { return $text -is [string] -and [Array]::IndexOf($choices, $text) -ge 0 }

    static [object] Sorted([object]$texts) {
        $sorted = [Collections.Generic.List[string]]::new()
        foreach ($text in $texts) { $sorted.Add($text) }
        $sorted.Sort([StringComparer]::Ordinal)
        return $sorted.ToArray()
    }

    # 並べ替えのキーの順に、対応する値を並べる。
    static [object] SortedBy([string[]]$keys, [object[]]$values) {
        $marked = [Collections.Generic.List[string]]::new()
        for ($at = 0; $at -lt $keys.Length; $at++) { $marked.Add($keys[$at] + [char]0 + $at.ToString('d10')) }
        $sorted = [Collections.Generic.List[object]]::new()
        foreach ($key in [Text]::Sorted($marked)) { $sorted.Add($values[[int]$key.Substring($key.Length - 10)]) }
        return $sorted.ToArray()
    }

    # UTF-8として読めなければ$nullを返す。
    static [object] Decode([byte[]]$bytes) {
        try {
            $text = [Text]::Utf8.GetString($bytes)
        } catch {
            return $null
        }
        if ($text.Length -gt 0 -and [int]$text[0] -eq 0xFEFF) { return $text.Substring(1) }
        return $text
    }

    # 2の53乗までの整数はlong、それ以外はdoubleにする。
    static [object] ToNumber([string]$text) {
        $value = [double]::PositiveInfinity
        if (-not [double]::TryParse($text, [Globalization.NumberStyles]::Float, [Text]::Invariant, [ref]$value)) {
            $value = [double]::PositiveInfinity
        }
        if ([math]::Abs($value) -le 9007199254740992 -and [math]::Floor($value) -eq $value) { return [long]$value }
        return $value
    }

    # JavaScriptと同じ形で数を書く。
    static [string] Number([object]$value) {
        if ($value -isnot [double]) { return ([long]$value).ToString([Text]::Invariant) }
        if ([double]::IsNaN($value) -or [double]::IsInfinity($value)) { return 'null' }
        $written = ''
        $same = 0.0
        $fewest = if ([math]::Abs($value) -lt 2.3e-308) { 0 } else { 14 }
        foreach ($precision in $fewest..16) {
            $written = $value.ToString("E$precision", [Text]::Invariant)
            if ([double]::TryParse($written, [Globalization.NumberStyles]::Float, [Text]::Invariant, [ref]$same) -and $same -eq $value) { break }
        }
        $sign = if ($written.StartsWith('-')) { '-' } else { '' }
        $parts = $written.TrimStart('-').Split('E')
        $digits = $parts[0].Replace('.', '').TrimEnd('0')
        $point = [int]$parts[1] + 1
        if ($digits.Length -le $point -and $point -le 21) { return $sign + $digits.PadRight($point, '0') }
        if ($point -gt 0 -and $point -le 21) { return $sign + $digits.Substring(0, $point) + '.' + $digits.Substring($point) }
        if ($point -gt -6 -and $point -le 0) { return $sign + '0.' + ('0' * -$point) + $digits }
        $fraction = if ($digits.Length -gt 1) { '.' + $digits.Substring(1) } else { '' }
        $exponent = if ($point -gt 0) { '+' } else { '-' }
        return $sign + $digits.Substring(0, 1) + $fraction + 'e' + $exponent + [math]::Abs($point - 1)
    }

    static [string] Random([int]$count) {
        $bytes = [byte[]]::new($count)
        $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
        $generator.GetBytes($bytes)
        $generator.Dispose()
        return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    }

    static [string] Uuid() {
        $hex = [Text]::Random(16)
        $variant = '89ab'.Substring([Convert]::ToInt32($hex.Substring(16, 1), 16) -band 3, 1)
        $groups = $hex.Substring(0, 8), $hex.Substring(8, 4), ('4' + $hex.Substring(13, 3)), ($variant + $hex.Substring(17, 3)), $hex.Substring(20)
        return $groups -join '-'
    }
}

# JSONのオブジェクトはOrdinalで比べるOrderedDictionary、配列はobject[]にする。
class Json {
    static [regex]$TokenPattern = [regex]::new('\G[ \t\n\r]*([{}\[\]:,]|"(?>[^"\\\x00-\x1F]+|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null)')
    static [regex]$End = [regex]::new('\G[ \t\n\r]*\z')
    static [regex]$ArrayIndex = [regex]::new('\A(?:0|[1-9][0-9]{0,9})\z')
    static [regex]$Escaped = [regex]::new('[\x00-\x1F"\\]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]')
    static [string]$EscapeNames = '"\/bfnrt'
    static [string]$EscapeValues = "`"\/`b`f`n`r`t"
    static [string]$MaxDepth = 200

    [string]$Source
    [int]$Position = 0
    [object]$Problem = $null

    Json([string]$source) { $this.Source = $source }

    static [Collections.Specialized.OrderedDictionary] Object() {
        return [Collections.Specialized.OrderedDictionary]::new([StringComparer]::Ordinal)
    }

    # 名前と値を交互に並べた配列から、値が$nullの項目を除いたオブジェクトを作る。
    static [Collections.Specialized.OrderedDictionary] Defined([object[]]$pairs) {
        $json = [Json]::Object()
        for ($at = 0; $at -lt $pairs.Length; $at += 2) {
            if ($null -ne $pairs[$at + 1]) { $json.Add($pairs[$at], $pairs[$at + 1]) }
        }
        return $json
    }

    static [Collections.Specialized.OrderedDictionary] With([object]$base, [string]$key, [object]$value) {
        $json = [Json]::Object()
        foreach ($entry in $base.GetEnumerator()) { $json.Add($entry.Key, $entry.Value) }
        $json[$key] = $value
        return $json
    }

    [string] Next() {
        $found = [Json]::TokenPattern.Match($this.Source, $this.Position)
        if (-not $found.Success) {
            if ($null -eq $this.Problem) { $this.Problem = "$($this.Position + 1)文字目を読めません" }
            return ''
        }
        $this.Position = $found.Index + $found.Length
        return $found.Groups[1].Value
    }

    [void] Expect([string]$token, [string]$expected) {
        if ($null -eq $this.Problem -and -not [Text]::Same($token, $expected)) { $this.Problem = "$($this.Position)文字目が${expected}ではありません" }
    }

    static [string] Unescape([string]$token) {
        $body = $token.Substring(1, $token.Length - 2)
        $slash = $body.IndexOf([char]'\')
        if ($slash -lt 0) { return $body }
        $text = [Text.StringBuilder]::new($body.Length)
        $start = 0
        while ($slash -ge 0) {
            $null = $text.Append($body, $start, $slash - $start)
            $name = $body[$slash + 1]
            if ([int]$name -eq 117) {
                $null = $text.Append([char][Convert]::ToInt32($body.Substring($slash + 2, 4), 16))
                $start = $slash + 6
            } else {
                $null = $text.Append([Json]::EscapeValues[[Json]::EscapeNames.IndexOf($name)])
                $start = $slash + 2
            }
            $slash = $body.IndexOf([char]'\', $start)
        }
        $null = $text.Append($body, $start, $body.Length - $start)
        return $text.ToString()
    }

    [object] Value([string]$token, [int]$depth) {
        if ($null -ne $this.Problem) { return $null }
        if ($depth -gt [Json]::MaxDepth) { $this.Problem = '入れ子が深すぎます'; return $null }
        $first = [int]$token[0]
        if ($first -eq 34) { return [Json]::Unescape($token) }
        if ($first -eq 123) { return $this.ObjectValue($depth) }
        if ($first -eq 91) { return $this.ArrayValue($depth) }
        if ($first -eq 116) { return $true }
        if ($first -eq 102) { return $false }
        if ($first -eq 110) { return $null }
        if ($first -eq 45 -or ($first -ge 48 -and $first -le 57)) { return [Text]::ToNumber($token) }
        $this.Problem = "$($this.Position)文字目に値がありません"
        return $null
    }

    [object] ArrayValue([int]$depth) {
        $items = [Collections.Generic.List[object]]::new()
        $token = $this.Next()
        if ([Text]::Same($token, ']')) { return $items.ToArray() }
        while ($null -eq $this.Problem) {
            $items.Add($this.Value($token, $depth + 1))
            $token = $this.Next()
            if ([Text]::Same($token, ']')) { break }
            $this.Expect($token, ',')
            $token = $this.Next()
        }
        return $items.ToArray()
    }

    [object] ObjectValue([int]$depth) {
        $json = [Json]::Object()
        $indexes = [Collections.Generic.List[string]]::new()
        $token = $this.Next()
        if ([Text]::Same($token, '}')) { return $json }
        while ($null -eq $this.Problem) {
            if (-not [Text]::Starts($token, '"')) { $this.Expect($token, '"'); break }
            $key = [Json]::Unescape($token)
            $this.Expect($this.Next(), ':')
            $value = $this.Value($this.Next(), $depth + 1)
            if (-not $json.Contains($key) -and [Json]::ArrayIndex.IsMatch($key) -and [long]$key -lt 4294967295) { $indexes.Add($key) }
            $json[$key] = $value
            $token = $this.Next()
            if ([Text]::Same($token, '}')) { break }
            $this.Expect($token, ',')
            $token = $this.Next()
        }
        if ($indexes.get_Count() -eq 0) { return $json }
        return [Json]::IndexesFirst($json, $indexes)
    }

    # JavaScriptのオブジェクトは、配列の添字の形をした名前を先に、小さい順に並べる。
    static [object] IndexesFirst([object]$json, [object]$indexes) {
        $ordered = [Json]::Object()
        $numbers = [long[]]$indexes.ToArray()
        [Array]::Sort($numbers)
        foreach ($number in $numbers) { $ordered.Add([Text]::Number($number), $json[[Text]::Number($number)]) }
        foreach ($entry in $json.GetEnumerator()) {
            if (-not $ordered.Contains($entry.Key)) { $ordered.Add($entry.Key, $entry.Value) }
        }
        return $ordered
    }

    static [string] QuotedText([string]$text) {
        if (-not [Json]::Escaped.IsMatch($text)) { return '"' + $text + '"' }
        $quoted = [Text.StringBuilder]::new($text.Length + 16)
        $null = $quoted.Append('"')
        $start = 0
        foreach ($found in [Json]::Escaped.Matches($text)) {
            $null = $quoted.Append($text, $start, $found.Index - $start)
            $name = [Json]::EscapeValues.IndexOf($text[$found.Index])
            if ($name -ge 0) {
                $null = $quoted.Append('\').Append([Json]::EscapeNames[$name])
            } else {
                $null = $quoted.Append('\u').Append(([int]$text[$found.Index]).ToString('x4'))
            }
            $start = $found.Index + 1
        }
        return $quoted.Append($text, $start, $text.Length - $start).Append('"').ToString()
    }

    static [void] Write([Text.StringBuilder]$out, [object]$value, [string]$indent) {
        if ($null -eq $value) { $null = $out.Append('null'); return }
        if ($value -is [string]) { $null = $out.Append([Json]::QuotedText($value)); return }
        if ($value -is [bool]) { $null = $out.Append($(if ($value) { 'true' } else { 'false' })); return }
        $isObject = $value -is [Collections.IDictionary]
        if (-not $isObject -and $value -isnot [array]) { $null = $out.Append([Text]::Number($value)); return }
        $inner = $indent + '  '
        $separator = "`n"
        $null = $out.Append($(if ($isObject) { '{' } else { '[' }))
        if ($isObject) {
            foreach ($entry in $value.GetEnumerator()) {
                $null = $out.Append($separator).Append($inner).Append([Json]::QuotedText($entry.Key)).Append(': ')
                [Json]::Write($out, $entry.Value, $inner)
                $separator = ",`n"
            }
        } else {
            for ($at = 0; $at -lt $value.Length; $at++) {
                $null = $out.Append($separator).Append($inner)
                [Json]::Write($out, $value[$at], $inner)
                $separator = ",`n"
            }
        }
        if ($separator.Length -eq 2) { $null = $out.Append("`n").Append($indent) }
        $null = $out.Append($(if ($isObject) { '}' } else { ']' }))
    }

    static [string] Text([object]$value) {
        $out = [Text.StringBuilder]::new()
        [Json]::Write($out, $value, '')
        return $out.ToString()
    }
}

# 値を確かめながら読む。最初の失敗だけをFailureに残す。
class Reader {
    static [Missing]$Missing = [Missing]::new()
    [object]$Failure = $null

    [bool] Failed() { return $null -ne $this.Failure }

    [object] Stop([object]$failure) {
        if ($null -eq $this.Failure) { $this.Failure = $failure }
        return $null
    }

    [object] Fail([string]$path, [string]$expected) { return $this.Stop("${path}: $expected") }

    # 項目が無いか、型が違う時の失敗。
    [object] Mismatch([object]$value, [string]$path, [string]$expected, [string]$otherwise) {
        if ([Reader]::IsMissing($value)) { return $this.Fail($path, "この項目がありません(${expected}が要ります)") }
        return $this.Fail($path, $otherwise)
    }

    [object] Mismatch([object]$value, [string]$path, [string]$expected) { return $this.Mismatch($value, $path, $expected, "${expected}ではありません") }

    static [object] Field([object]$json, [string]$key) {
        if ($json -is [Collections.IDictionary] -and $json.Contains($key)) { return $json[$key] }
        return [Reader]::Missing
    }

    static [bool] IsMissing([object]$value) { return $value -is [Missing] }

    [object] Json([string]$text, [string]$path) {
        if ($this.Failed()) { return $null }
        $parser = [Json]::new($text)
        $value = $parser.Value($parser.Next(), 0)
        if ($null -eq $parser.Problem -and -not [Json]::End.IsMatch($text, $parser.Position)) { $parser.Problem = "$($parser.Position + 1)文字目の後に余分な文字があります" }
        if ($null -ne $parser.Problem) { return $this.Fail($path, "JSONとして読めません($($parser.Problem))") }
        return $value
    }

    [object] Object([object]$value, [string]$path) {
        if ($this.Failed() -or $value -is [Collections.IDictionary]) { return $value }
        return $this.Mismatch($value, $path, 'オブジェクト')
    }

    # 失敗した時も空の配列を返すので、そのまま繰り返しに使える。
    [object] Array([object]$value, [string]$path) {
        if (-not $this.Failed()) {
            if ($value -is [array]) { return $value }
            $null = $this.Mismatch($value, $path, '配列')
        }
        return [object[]]@()
    }

    [object] OptionalArray([object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return [object[]]@() }
        return $this.Array($value, $path)
    }

    [object] String([object]$value, [string]$path) {
        if ($this.Failed()) { return $null }
        if ($value -is [string]) { return $value }
        return $this.Mismatch($value, $path, '文字列')
    }

    [object] NonEmpty([object]$value, [string]$path) {
        $text = $this.String($value, $path)
        if ($this.Failed() -or $text.Length -gt 0) { return $text }
        return $this.Fail($path, '空の文字列です')
    }

    [object] Strings([object]$value, [string]$path) {
        $items = $this.OptionalArray($value, $path)
        for ($at = 0; $at -lt $items.Length; $at++) { $null = $this.String($items[$at], "${path}[$at]") }
        return $items
    }

    [object] Boolean([object]$value, [string]$path) {
        if ($this.Failed() -or $value -is [bool]) { return $value }
        return $this.Mismatch($value, $path, '真偽値')
    }

    static [bool] IsInteger([object]$value, [long]$minimum) {
        if ($value -is [long]) { return $value -ge $minimum }
        return $value -is [double] -and -not [double]::IsInfinity($value) -and [math]::Floor($value) -eq $value -and $value -ge $minimum
    }

    [object] Positive([object]$value, [string]$path) {
        if ($this.Failed() -or [Reader]::IsInteger($value, 1)) { return $value }
        return $this.Mismatch($value, $path, '1以上の整数')
    }

    [object] Index([object]$value, [string]$path) {
        if ($this.Failed() -or [Reader]::IsInteger($value, 0)) { return $value }
        return $this.Mismatch($value, $path, '0以上の整数')
    }

    [object] OneOf([object]$value, [string[]]$choices, [string]$path) {
        if ($this.Failed() -or [Text]::IsOneOf($value, $choices)) { return $value }
        $otherwise = ($choices -join '、') + $(if ($choices.Length -eq 1) { 'ではありません' } else { 'のどれでもありません' })
        return $this.Mismatch($value, $path, $choices -join 'か', $otherwise)
    }

    [object] OptionalObject([object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return $null }
        return $this.Object($value, $path)
    }

    [object] OptionalString([object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return $null }
        return $this.String($value, $path)
    }

    [object] OptionalNonEmpty([object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return $null }
        return $this.NonEmpty($value, $path)
    }

    [object] OptionalPositive([object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return $null }
        return $this.Positive($value, $path)
    }

    [object] OptionalIndex([object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return $null }
        return $this.Index($value, $path)
    }

    [void] OnlyKeys([object]$json, [string[]]$allowed, [string]$path) {
        if ($this.Failed()) { return }
        $unexpected = [Collections.Generic.List[string]]::new()
        foreach ($entry in $json.GetEnumerator()) {
            if (-not [Text]::IsOneOf($entry.Key, $allowed)) { $unexpected.Add($entry.Key) }
        }
        if ($unexpected.get_Count() -gt 0) { $null = $this.Fail($path, "知らない項目があります($($unexpected -join '、'))") }
    }
}

class Clock {
    static [regex]$UtcDateTime = [regex]::new('\A([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?Z\z')
    static [string]$Expected = 'UTCの日時(2026-12-13T07:35:03.000Zの形)ではありません'
    static [DateTime]$Epoch = [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)

    static [int] DaysInMonth([int]$year, [int]$month) {
        $leap = $year % 4 -eq 0 -and ($year % 100 -ne 0 -or $year % 400 -eq 0)
        if ($month -eq 2 -and $leap) { return 29 }
        return (31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[$month - 1]
    }

    static [long] DaysFromEpoch([int]$year, [int]$month, [int]$day) {
        $shifted = if ($month -gt 2) { $year } else { $year - 1 }
        $era = [long][math]::Floor($shifted / 400)
        $yearOfEra = $shifted - $era * 400
        $dayOfYear = [math]::Floor((153 * (($month + 9) % 12) + 2) / 5) + $day - 1
        return $era * 146097 + $yearOfEra * 365 + [math]::Floor($yearOfEra / 4) - [math]::Floor($yearOfEra / 100) + $dayOfYear - 719468
    }

    # エポックからのミリ秒を返す。形か暦の日付が正しくなければ$nullを返す。
    static [object] Millis([string]$text) {
        $found = [Clock]::UtcDateTime.Match($text)
        if (-not $found.Success) { return $null }
        $parts = [int[]]::new(7)
        for ($at = 1; $at -le 6; $at++) { $parts[$at] = [int]$found.Groups[$at].Value }
        $year, $month, $day, $hour, $minute, $second = $parts[1..6]
        if ($month -lt 1 -or $month -gt 12 -or $day -lt 1 -or $day -gt [Clock]::DaysInMonth($year, $month)) { return $null }
        if ($hour -gt 23 -or $minute -gt 59 -or $second -gt 59) { return $null }
        $seconds = [Clock]::DaysFromEpoch($year, $month, $day) * 86400 + $hour * 3600 + $minute * 60 + $second
        return [long]($seconds * 1000 + [int]$found.Groups[7].Value.PadRight(3, '0').Substring(0, 3))
    }

    static [string] Now() { return [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', [Text]::Invariant) }

    static [string] LocalStamp([long]$millis) {
        return [Clock]::Epoch.AddMilliseconds($millis).ToLocalTime().ToString('yyyyMMdd-HHmmss', [Text]::Invariant)
    }

    static [object] Read([Reader]$reader, [object]$value, [string]$path) {
        $text = $reader.String($value, $path)
        if ($reader.Failed() -or $null -ne [Clock]::Millis($text)) { return $text }
        return $reader.Fail($path, [Clock]::Expected)
    }
}

class Paths {
    static [regex]$Scheme = [regex]::new('\A[A-Za-z][A-Za-z0-9+.-]*:')
    static [regex]$RootHead = [regex]::new('\A(?://(?=[^/]+/[^/])|/|[A-Za-z]:/)')
    static [regex]$SharedFolder = [regex]::new('\A//[^/]+/[^/]')
    static [regex]$AbsoluteUri = [regex]::new('\A[A-Za-z][A-Za-z0-9+.-]*:[!-~\u00A1-\uFFFF]+\z')
    static [regex]$HttpUri = [regex]::new('\A[Hh][Tt][Tt][Pp][Ss]?://(?![/?#])[!-~\u00A1-\uFFFF]+\z')
    static [regex]$UserOutsideSsh = [regex]::new('\A((?!(?:[a-z0-9+.-]*\+)?ssh:)[a-z][a-z0-9+.-]*://)[^/?#]*@', 'IgnoreCase, CultureInvariant')
    static [regex]$Password = [regex]::new('\A([a-z][a-z0-9+.-]*://[^/?#:@]*):[^/?#]*@', 'IgnoreCase, CultureInvariant')
    static [regex]$LocalFolders = [regex]::new('\A(?:file:|(?=[a-z]:[\\/]))(?:[^\\/]*[\\/])+(?=[^\\/])', 'IgnoreCase, CultureInvariant')
    static [regex]$BrokenPercent = [regex]::new('%(?![0-9A-Fa-f]{2})')

    # 認証情報と、手元のフォルダの絶対パスを除く。
    static [string] PublicUri([string]$uri) {
        $anonymous = [Paths]::Password.Replace([Paths]::UserOutsideSsh.Replace($uri, '$1'), '$1@')
        return [Paths]::LocalFolders.Replace($anonymous, 'file:///')
    }

    static [bool] IsSafeRelative([string]$path) {
        if ($path.Contains('\') -or [Paths]::Scheme.IsMatch($path)) { return $false }
        foreach ($segment in $path.Split('/')) {
            if ([Text]::IsOneOf($segment, @('', '.', '..'))) { return $false }
        }
        return $true
    }

    static [bool] IsAbsolute([string]$path) {
        $root = [Paths]::RootHead.Match($path)
        return $root.Success -and [Paths]::IsSafeRelative($path.Substring($root.Length))
    }

    static [bool] IsWorkspace([string]$path) { return $path.Length -eq 0 -or [Paths]::IsSafeRelative($path) }

    static [string] Normalize([string]$path) {
        $unified = $path.Replace('\', '/')
        $segments = [Collections.Generic.List[string]]::new()
        foreach ($segment in $unified.Split('/')) {
            if (-not [Text]::IsOneOf($segment, @('', '.'))) { $segments.Add($segment) }
        }
        $body = $segments -join '/'
        if ([Paths]::SharedFolder.IsMatch($unified)) { return '//' + $body }
        if ([Text]::Starts($unified, '/')) { return '/' + $body }
        return $body
    }

    static [string] Join([string]$folder, [string]$path) {
        if ($folder.Length -eq 0) { return $path }
        if ($path.Length -eq 0) { return $folder }
        $joined = [regex]::Replace("$folder/$path", '/{2,}', '/')
        if ([Paths]::SharedFolder.IsMatch($folder)) { return '/' + $joined }
        return $joined
    }

    static [bool] IsWithin([string]$path, [string]$folder) {
        return $folder.Length -eq 0 -or [Text]::Same($path, $folder) -or [Text]::Starts($path, "$folder/")
    }

    static [string] ToUri([string]$path) {
        if ($path.Length -eq 0) { return './' }
        $segments = [Collections.Generic.List[string]]::new()
        foreach ($segment in $path.Split('/')) {
            $escaped = [Uri]::EscapeDataString($segment)
            $segments.Add($escaped.Replace('%21', '!').Replace('%27', "'").Replace('%28', '(').Replace('%29', ')').Replace('%2A', '*'))
        }
        return $segments -join '/'
    }

    static [string] FolderUri([string]$path) {
        if ($path.Length -eq 0) { return './' }
        return [Paths]::ToUri($path) + '/'
    }

    static [object] DecodeSegment([string]$segment) {
        if ([Paths]::BrokenPercent.IsMatch($segment)) { return $null }
        $bytes = [Collections.Generic.List[byte]]::new()
        $at = 0
        while ($at -lt $segment.Length) {
            $percent = $segment.IndexOf([char]'%', $at)
            $end = if ($percent -lt 0) { $segment.Length } else { $percent }
            $bytes.AddRange([Text.Encoding]::UTF8.GetBytes($segment.Substring($at, $end - $at)))
            if ($percent -ge 0) { $bytes.Add([Convert]::ToByte($segment.Substring($percent + 1, 2), 16)) }
            $at = $end + 3
        }
        try {
            return [Text]::Utf8.GetString($bytes.ToArray())
        } catch {
            return $null
        }
    }

    static [object] FromUri([Reader]$reader, [object]$value, [string]$path) {
        $uri = $reader.NonEmpty($value, $path)
        if ($reader.Failed()) { return $null }
        if ([Text]::Same($uri, './')) { return '' }
        if (-not $uri.Contains('%')) { return $uri }
        $segments = [Collections.Generic.List[string]]::new()
        foreach ($segment in $uri.Split('/')) {
            $decoded = [Paths]::DecodeSegment($segment)
            if ($null -eq $decoded) { return $reader.Fail($path, "パーセントエンコードを戻せません($uri)") }
            $segments.Add($decoded)
        }
        return $segments -join '/'
    }
}

class Region {
    [object]$StartLine
    [object]$StartColumn
    [object]$EndLine
    [object]$EndColumn

    Region([object]$startLine, [object]$startColumn, [object]$endLine, [object]$endColumn) {
        $this.StartLine = $startLine
        $this.StartColumn = $startColumn
        $this.EndLine = $endLine
        $this.EndColumn = $endColumn
    }

    static [object] Read([Reader]$reader, [object]$value, [string]$path) {
        $json = $reader.Object($value, $path)
        $start = $reader.Positive([Reader]::Field($json, 'startLine'), "$path.startLine")
        $startAt = $reader.OptionalPositive([Reader]::Field($json, 'startColumn'), "$path.startColumn")
        $end = $reader.OptionalPositive([Reader]::Field($json, 'endLine'), "$path.endLine")
        $endAt = $reader.OptionalPositive([Reader]::Field($json, 'endColumn'), "$path.endColumn")
        if ($reader.Failed()) { return $null }
        $last = if ($null -eq $end) { $start } else { $end }
        if ($last -lt $start) { return $reader.Fail($path, '終了行が開始行より前です') }
        if ($last -eq $start -and $null -ne $startAt -and $null -ne $endAt -and $endAt -lt $startAt) {
            return $reader.Fail($path, '終了列が開始列より前です')
        }
        return [Region]::new($start, $startAt, $end, $endAt)
    }

    [object] LastLine() { if ($null -eq $this.EndLine) { return $this.StartLine } else { return $this.EndLine } }

    [bool] SameAs([Region]$other) {
        return $this.StartLine -eq $other.StartLine -and $this.StartColumn -eq $other.StartColumn -and
        $this.EndLine -eq $other.EndLine -and $this.EndColumn -eq $other.EndColumn
    }

    [object] ToJson() {
        return [Json]::Defined(@('startLine', $this.StartLine, 'startColumn', $this.StartColumn, 'endLine', $this.EndLine, 'endColumn', $this.EndColumn))
    }
}

# 行の範囲。
class Span {
    [object]$Start
    [object]$End
    Span([object]$start, [object]$end) { $this.Start = $start; $this.End = $end }

    static [Span] Of([Region]$region) {
        $last = $region.LastLine()
        if ($last -gt $region.StartLine -and $region.EndColumn -eq 1) { return [Span]::new($region.StartLine, $last - 1) }
        return [Span]::new($region.StartLine, $last)
    }

    [Region] WholeLines() {
        if ($this.Start -eq $this.End) { return [Region]::new($this.Start, $null, $null, $null) }
        return [Region]::new($this.Start, $null, $this.End, $null)
    }

    static [string] Describe([object]$spans) {
        $texts = [Collections.Generic.List[string]]::new()
        foreach ($span in $spans) {
            $first = [Text]::Number($span.Start)
            $texts.Add($(if ($span.Start -eq $span.End) { $first } else { "${first}〜$([Text]::Number($span.End))" }))
        }
        return $texts -join '、'
    }

    static [string] DescribeLines([object]$lines) {
        $spans = [Collections.Generic.List[Span]]::new()
        $last = $null
        foreach ($line in $lines) {
            if ($null -ne $last -and $last.End + 1 -eq $line) {
                $last.End = $line
            } else {
                $last = [Span]::new($line, $line)
                $spans.Add($last)
            }
        }
        return [Span]::Describe($spans)
    }

    [object] Outside([object]$lines) {
        $gaps = [Collections.Generic.List[Span]]::new()
        $next = $this.Start
        foreach ($line in $lines) {
            if ($line -lt $next) { continue }
            if ($line -gt $this.End) { break }
            if ($line -gt $next) { $gaps.Add([Span]::new($next, $line - 1)) }
            $next = $line + 1
        }
        if ($next -le $this.End) { $gaps.Add([Span]::new($next, $this.End)) }
        return $gaps.ToArray()
    }
}

# スナップショットの文。行への分割を1回で済ませる。
class Snapshot {
    static [Collections.Generic.Dictionary[string, Snapshot]]$Known = [Collections.Generic.Dictionary[string, Snapshot]]::new([StringComparer]::Ordinal)
    [string]$Contents
    [string[]]$Lines
    [string]$LineBreak

    Snapshot([string]$contents) {
        $this.Contents = $contents
        $this.Lines = [Text]::Lines($contents)
        $found = [Text]::LineBreak.Match($contents)
        $this.LineBreak = if ($found.Success) { $found.Value } else { "`n" }
    }

    static [Snapshot] Of([string]$contents) {
        if (-not [Snapshot]::Known.ContainsKey($contents)) { [Snapshot]::Known[$contents] = [Snapshot]::new($contents) }
        return [Snapshot]::Known[$contents]
    }

    [bool] Holds([Region]$region) {
        $last = $region.LastLine()
        if ($last -gt $this.Lines.Length) { return $false }
        $lastEnd = $this.Lines[$last - 1].Length + 1
        $start = if ($null -eq $region.StartColumn) { 1 } else { $region.StartColumn }
        $end = if ($null -eq $region.EndColumn) { $lastEnd } else { $region.EndColumn }
        if ($start -gt $this.Lines[$region.StartLine - 1].Length + 1 -or $end -gt $lastEnd) { return $false }
        return $region.StartLine -lt $last -or $start -le $end
    }

    [Region] Deletion([Span]$span) {
        if ($span.End -lt $this.Lines.Length) { return [Region]::new($span.Start, [long]1, $span.End + 1, [long]1) }
        if ($span.Start -lt 2) { return $span.WholeLines() }
        $previousEnd = [long]$this.Lines[$span.Start - 2].Length + 1
        return [Region]::new($span.Start - 1, $previousEnd, $span.End, [long]$this.Lines[$span.End - 1].Length + 1)
    }

    # 範囲の行を置き換えるSARIFの置き換えの、消す範囲と足す文を返す。
    [object] Replacement([Span]$span, [string[]]$lines) {
        if ($lines.Length -eq 0) { return @($this.Deletion($span), '') }
        return @($span.WholeLines(), ($lines -join $this.LineBreak))
    }

    # 置き換えが範囲の行の丸ごとの置き換えなら置き換えた後の行を、そうでなければ$nullを返す。
    [object] ReplacedLines([Span]$span, [Region]$region, [string]$inserted) {
        if ($inserted.Length -eq 0 -and $region.SameAs($this.Deletion($span))) { return [string[]]@() }
        if (-not $region.SameAs($span.WholeLines())) { return $null }
        $replaced = $inserted.Split([string[]]@($this.LineBreak), [StringSplitOptions]::None)
        foreach ($line in $replaced) {
            if ([Text]::LineBreak.IsMatch($line)) { return $null }
        }
        return $replaced
    }
}

class PatchBlock {
    [object]$Start
    [Collections.Generic.List[string]]$Lines = [Collections.Generic.List[string]]::new()
}

# 差分に出たファイルの、変更前と変更後のパスとハンクの行。
class PatchPair {
    [object]$Before
    [object]$After
    [hashtable]$Blocks = @{
        before = [Collections.Generic.List[object]]::new()
        after = [Collections.Generic.List[object]]::new()
    }

    static [string] KeyOf([object]$before, [object]$after) { return "$before`0$after" }

    [string] Describe() {
        if ($null -eq $this.Before) { return "追加した$($this.After)(added)" }
        if ($null -eq $this.After) { return "削除した$($this.Before)(deleted)" }
        if ([Text]::Same($this.Before, $this.After)) { return "$($this.After)の変更" }
        return "$($this.Before)から$($this.After)への変更(renamedかcopied)"
    }

    static [string] Comparable([string]$line) {
        $text = if ($line.Length -gt 0 -and [int]$line[0] -eq 0xFEFF) { $line.Substring(1) } else { $line }
        return [Patch]::Keyword.Replace($text, '$$$1$$')
    }

    # 中身と最初に違う行の番号を返す。
    [object] DifferingLine([string]$side, [string]$text) {
        $lines = [regex]::Split($text, '\r?\n')
        foreach ($block in $this.Blocks[$side]) {
            $number = $block.Start
            foreach ($line in $block.Lines) {
                if ($number -lt 1 -or $number -gt $lines.Length) { return $number }
                $current = $lines[$number - 1]
                if (-not [Text]::Same($current, $line) -and -not [Text]::Same([PatchPair]::Comparable($current), [PatchPair]::Comparable($line))) { return $number }
                $number++
            }
        }
        return $null
    }
}

# 統一diff。
class Patch {
    static [regex]$HunkHeader = [regex]::new('\A@@ -([0-9]+)(?:,([0-9]+))? \+([0-9]+)(?:,([0-9]+))? @@')
    static [regex]$LinkOrSubmodule = [regex]::new('\A(?:(?:new|deleted) file mode|index \S+) (?:120000|160000)\z')
    static [regex]$Keyword = [regex]::new('\$([A-Za-z]+):[^$]*\$')
    static [regex]$OctalByte = [regex]::new('\G[0-7]{3}')
    static [string]$EscapeNames = 'abtnvfr"\'
    static [byte[]]$EscapeBytes = [byte[]](7, 8, 9, 10, 11, 12, 13, 34, 92)

    [string[]]$Lines
    [Collections.Specialized.OrderedDictionary]$Changed = [Json]::Object()
    [Collections.Generic.List[object]]$Pairs = [Collections.Generic.List[object]]::new()
    [Collections.Generic.List[object]]$Errors = [Collections.Generic.List[object]]::new()
    [bool]$HasHeader = $false
    [object]$File = $null

    Patch([string]$text) {
        $this.Lines = [regex]::Split([regex]::Replace($text, '\r?\n\z', ''), '\r?\n')
        $at = 0
        while ($at -lt $this.Lines.Length) { $at = $this.ReadAt($at) }
    }

    [int] ReadAt([int]$at) {
        $next = if ($at + 1 -lt $this.Lines.Length) { $this.Lines[$at + 1] } else { '' }
        if ([Text]::Starts($this.Lines[$at], '--- ') -and [Text]::Starts($next, '+++ ')) {
            $before = [Reader]::new()
            $after = [Reader]::new()
            $pair = [PatchPair]@{
                Before = [Patch]::PathOf($before, $this.Lines[$at].Substring(4), "$($at + 1)行目", '変更前')
                After = [Patch]::PathOf($after, $next.Substring(4), "$($at + 2)行目", '変更後')
            }
            $this.File = $pair
            foreach ($reader in $before, $after) { if ($reader.Failed()) { $this.Errors.Add($reader.Failure); $this.File = $null } }
            $this.HasHeader = $true
            $isLink = $false
            for ($above = [math]::Max(0, $at - 2); $above -lt $at; $above++) { $isLink = $isLink -or [Patch]::LinkOrSubmodule.IsMatch($this.Lines[$above]) }
            if (-not $isLink -and ($null -ne $pair.Before -or $null -ne $pair.After)) { $this.Pairs.Add($pair) }
            return $at + 2
        }
        $header = [Patch]::HunkHeader.Match($this.Lines[$at])
        if ($header.Success) { return $this.ReadHunk($at, $header) }
        return $at + 1
    }

    static [object] PathOf([Reader]$reader, [string]$rest, [string]$path, [string]$side) {
        if ([Text]::Starts($rest, '"')) {
            $text = [Patch]::Unquote($reader, $rest.Substring(0, $rest.LastIndexOf([char]'"') + 1), $path)
        } else {
            $text = $rest.Split("`t")[0]
        }
        if ($reader.Failed() -or [Text]::Same($text, '/dev/null')) { return $null }
        $normalized = [Paths]::Normalize($text)
        if ([Paths]::IsSafeRelative($normalized)) { return $normalized }
        return $reader.Fail($path, "${side}のファイルが、状態のフォルダからの相対パスではありません($text)")
    }

    static [object] Unquote([Reader]$reader, [string]$quoted, [string]$path) {
        $bytes = [Collections.Generic.List[byte]]::new()
        $at = 1
        while ($at -lt $quoted.Length) {
            $char = [int]$quoted[$at]
            if ($char -eq 34) {
                if ($at -ne $quoted.Length - 1) { return $reader.Fail($path, '引用符の後に文字があります') }
                $text = [Text]::Decode($bytes.ToArray())
                if ($null -eq $text) { return $reader.Fail($path, [Text]::NotUtf8) }
                return $text
            }
            if ($char -ne 92) {
                $end = $quoted.IndexOfAny([char[]]'"\', $at)
                $bytes.AddRange([Text]::Utf8.GetBytes($quoted.Substring($at, $end - $at)))
                $at = $end
                continue
            }
            $octal = [Patch]::OctalByte.Match($quoted, $at + 1)
            $name = if ($at + 1 -lt $quoted.Length) { [Patch]::EscapeNames.IndexOf($quoted[$at + 1]) } else { -1 }
            if ($octal.Success) {
                $bytes.Add([byte]([Convert]::ToInt32($octal.Value, 8) -band 255))
                $at += 4
            } elseif ($name -lt 0) {
                return $reader.Fail($path, "読めないエスケープです($($quoted.Substring($at, [math]::Min(2, $quoted.Length - $at))))")
            } else {
                $bytes.Add([Patch]::EscapeBytes[$name])
                $at += 2
            }
        }
        return $reader.Fail($path, '引用符が閉じていません')
    }

    static [object] Count([Text.RegularExpressions.Group]$group) {
        if ($group.Success) { return [Text]::ToNumber($group.Value) }
        return [long]1
    }

    [int] ReadHunk([int]$start, [Text.RegularExpressions.Match]$header) {
        $beforeLeft = [Patch]::Count($header.Groups[2])
        $afterLeft = [Patch]::Count($header.Groups[4])
        $beforeBlock = [PatchBlock]@{ Start = [Text]::ToNumber($header.Groups[1].Value) }
        $afterBlock = [PatchBlock]@{ Start = [Text]::ToNumber($header.Groups[3].Value) }
        $line = $afterBlock.Start
        $added = [Collections.Generic.List[object]]::new()
        $complete = $true
        $at = $start + 1
        while ($beforeLeft -gt 0 -or $afterLeft -gt 0) {
            $text = if ($at -ge $this.Lines.Length) { "`0" } elseif ($this.Lines[$at].Length -eq 0) { ' ' } else { $this.Lines[$at] }
            $first = [int]$text[0]
            $before = [int]($first -eq 45 -or $first -eq 32)
            $after = [int]($first -eq 43 -or $first -eq 32)
            if (($before + $after -eq 0 -and $first -ne 92) -or $before -gt $beforeLeft -or $after -gt $afterLeft) {
                $complete = $false
                break
            }
            if ($first -eq 43) { $added.Add($line) }
            if ($before) { $beforeBlock.Lines.Add($text.Substring(1)) }
            if ($after) { $afterBlock.Lines.Add($text.Substring(1)) }
            $line += $after
            $beforeLeft -= $before
            $afterLeft -= $after
            $at++
        }
        if (-not $complete) {
            $this.Errors.Add("$($start + 1)行目: ハンクの行数がヘッダーの指定より少ないか、+、-、空白以外で始まる行が含まれています")
        } elseif (-not $this.HasHeader) {
            $this.Errors.Add("$($start + 1)行目: ハンクの前に、---と+++の行がありません")
        } elseif ($null -ne $this.File) {
            $this.File.Blocks.before.Add($beforeBlock)
            $this.File.Blocks.after.Add($afterBlock)
            if ($null -ne $this.File.After -and $added.get_Count() -gt 0) { $this.Record($this.File.After, $added) }
        }
        return $at
    }

    [void] Record([string]$path, [object]$added) {
        if (-not $this.Changed.Contains($path)) { $this.Changed.Add($path, [Collections.Generic.SortedSet[double]]::new()) }
        foreach ($line in $added) { $null = $this.Changed[$path].Add($line) }
    }
}

class Rule {
    [string]$Id
    [object]$ShortDescription
    [object]$FullDescription
    [object]$HelpUri
}

# 観点ファイル。フロントマターは、題名と説明に使う項目だけを読む。
class CriterionText {
    static [regex]$FrontMatter = [regex]::new('\A---\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|\z)')
    static [regex]$HeadingLine = [regex]::new('\A {0,3}#{1,6}[ \t]+([^\u2028\u2029]+?)(?:[ \t]+#+)?[ \t]*\z')
    static [regex]$Fence = [regex]::new('\A {0,3}(`{3,}(?![^\u2028\u2029]*`)|~{3,})[ \t]*([^\u2028\u2029]*)')
    static [regex]$FieldLine = [regex]::new('\A([A-Za-z][A-Za-z0-9_-]*)[ \t]*:[ \t]*([^\u2028\u2029]*?)[ \t]*\z')
    static [regex]$BlockScalar = [regex]::new('\A([|>])[0-9+-]*\z')
    static [regex]$IndentedOrBlank = [regex]::new('\A(?:[ \t][^\u2028\u2029]*)?\z')
    static [int]$Limit = 1024

    static [string] Clip([string]$text) {
        $length = [math]::Min($text.Length, [CriterionText]::Limit)
        if ($length -gt 0 -and [char]::IsHighSurrogate($text[$length - 1])) { $length-- }
        return $text.Substring(0, $length)
    }

    static [string] Unquote([string]$raw) {
        if ($raw.Length -ge 2 -and [Text]::Starts($raw, '"') -and [Text]::Ends($raw, '"')) {
            $value = [Reader]::new().Json($raw, 'scalar')
            if ($value -is [string]) { return $value }
            return $raw.Substring(1, $raw.Length - 2)
        }
        if ($raw.Length -ge 2 -and [Text]::Starts($raw, "'") -and [Text]::Ends($raw, "'")) {
            return $raw.Substring(1, $raw.Length - 2).Replace("''", "'")
        }
        return $raw
    }

    static [string] Block([string]$style, [string[]]$lines, [int]$at) {
        $block = [Collections.Generic.List[string]]::new()
        while ($at -lt $lines.Length -and [CriterionText]::IndentedOrBlank.IsMatch($lines[$at])) {
            $block.Add([Text]::Trim($lines[$at]))
            $at++
        }
        if ([Text]::Same($style, '>')) { return $block -join ' ' }
        return $block -join "`n"
    }

    static [object] Fields([string]$frontMatter) {
        $fields = [Json]::Object()
        $lines = [Text]::Lines($frontMatter)
        for ($at = 0; $at -lt $lines.Length; $at++) {
            $found = [CriterionText]::FieldLine.Match($lines[$at])
            if (-not $found.Success) { continue }
            $raw = $found.Groups[2].Value
            $style = [CriterionText]::BlockScalar.Match($raw)
            $value = if ($style.Success) { [CriterionText]::Block($style.Groups[1].Value, $lines, $at + 1) } else { [CriterionText]::Unquote($raw) }
            $value = [Text]::Trim($value)
            $key = $found.Groups[1].Value
            if ($value.Length -gt 0 -and -not $fields.Contains($key)) { $fields.Add($key, $value) }
        }
        return $fields
    }

    static [object] FirstField([object]$fields, [string[]]$names) {
        foreach ($name in $names) {
            if ($fields.Contains($name)) { return [CriterionText]::Clip($fields[$name]) }
        }
        return $null
    }

    # コードブロックの外にある、先頭の見出しの文を返す。
    static [object] FirstHeading([string]$body) {
        $opened = $null
        foreach ($line in [Text]::Lines($body)) {
            $fenceLine = [CriterionText]::Fence.Match($line)
            $heading = [CriterionText]::HeadingLine.Match($line)
            if ($null -eq $opened -and $heading.Success) { return [CriterionText]::Clip($heading.Groups[1].Value) }
            if (-not $fenceLine.Success) { continue }
            if ($null -eq $opened) {
                $opened = $fenceLine.Groups[1].Value
            } elseif ([Text]::Starts($fenceLine.Groups[1].Value, $opened) -and $fenceLine.Groups[2].Length -eq 0) {
                $opened = $null
            }
        }
        return $null
    }

    static [string] TitleOf([string]$file, [object]$fields, [string]$body) {
        $title = [CriterionText]::FirstField($fields, @('shortDescription', 'title', 'name'))
        if ($null -ne $title) { return $title }
        $heading = [CriterionText]::FirstHeading($body)
        if ($null -ne $heading) { return $heading }
        $segments = $file.Split('/')
        $name = $segments[$segments.Length - 1]
        $isSkill = [string]::Equals($name, 'skill.md', [StringComparison]::OrdinalIgnoreCase)
        if ($isSkill -and $segments.Length -gt 1 -and $segments[$segments.Length - 2].Length -gt 0) {
            return [CriterionText]::Clip($segments[$segments.Length - 2])
        }
        $dot = $name.LastIndexOf([char]'.')
        if ($dot -gt 0) { return [CriterionText]::Clip($name.Substring(0, $dot)) }
        return [CriterionText]::Clip($name)
    }

    static [Rule] ToRule([string]$file, [string]$markdown, [object]$title) {
        $found = [CriterionText]::FrontMatter.Match($markdown)
        $fields = [CriterionText]::Fields($found.Groups[1].Value)
        $helpUri = $fields['helpUri']
        if ($null -eq $title) { $title = [CriterionText]::TitleOf($file, $fields, $markdown.Substring($found.Length)) }
        return [Rule]@{
            Id = $file
            ShortDescription = $title
            FullDescription = [CriterionText]::FirstField($fields, @('fullDescription', 'description'))
            HelpUri = $(if ($null -ne $helpUri -and [Paths]::HttpUri.IsMatch($helpUri)) { $helpUri })
        }
    }
}

class Target {
    [string]$Path
    [bool]$Directory
}

class Revision {
    [string]$RepositoryUri
    [string]$RevisionId
    [object]$Branch

    static [object] Read([Reader]$reader, [object]$value, [string]$path) {
        $json = $reader.Object($value, $path)
        $uri = $reader.NonEmpty([Reader]::Field($json, 'repositoryUri'), "$path.repositoryUri")
        if (-not $reader.Failed() -and -not [Paths]::AbsoluteUri.IsMatch($uri)) { $null = $reader.Fail("$path.repositoryUri", "絶対URIではありません($uri)") }
        $id = $reader.NonEmpty([Reader]::Field($json, 'revisionId'), "$path.revisionId")
        $name = $reader.OptionalNonEmpty([Reader]::Field($json, 'branch'), "$path.branch")
        if ($reader.Failed()) { return $null }
        return [Revision]@{ RepositoryUri = $uri; RevisionId = $id; Branch = $name }
    }

    [object] ToJson() {
        return [Json]::Defined(@('repositoryUri', $this.RepositoryUri, 'revisionId', $this.RevisionId, 'branch', $this.Branch))
    }
}

class DiffState {
    [object]$Label
}

class FolderState : DiffState {
    [string]$Folder
    FolderState([object]$label, [string]$folder) { $this.Label = $label; $this.Folder = $folder }
}

class RevisionState : DiffState {
    [Revision]$Revision
    RevisionState([object]$label, [Revision]$revision) { $this.Label = $label; $this.Revision = $revision }
}

# 変更前と変更後の組。Ofは、変更の種類と、変更前と変更後の有無が合う組だけを作る。
class Pair {
    [string]$Status
    [object]$Before
    [object]$After

    static [object] Of([string]$status, [object]$before, [object]$after) {
        $needsBefore = -not [Text]::Same($status, 'added')
        $needsAfter = -not [Text]::Same($status, 'deleted')
        if (($null -ne $before) -ne $needsBefore -or ($null -ne $after) -ne $needsAfter) { return $null }
        return [Pair]@{ Status = $status; Before = $before; After = $after }
    }

    static [object] SortedChanges([object[]]$changes) {
        $keys = [string[]]::new($changes.Length)
        for ($at = 0; $at -lt $changes.Length; $at++) {
            $path = if ($null -eq $changes[$at].After) { $changes[$at].Before } else { $changes[$at].After }
            $keys[$at] = "$path`0$($changes[$at].Status)"
        }
        return [Text]::SortedBy($keys, $changes)
    }
}

class PathsSubject {
    [object[]]$Targets
    [string[]]$Files
}

class DiffSubject {
    [DiffState]$Before
    [DiffState]$After
    [object[]]$Changes
    [object[]]$Pairs
}

class Artifact {
    [object]$Side
    [string]$Path
    [string]$Contents
}

class Fix {
    [string]$Description
    [string[]]$Lines
}

# 返信。Ofは、項目の誤りをReaderに残し、正しい返信だけを作る。
class Reply {
    static [string[]]$States = @('open', 'completed', 'not_planned')
    static [string[]]$Kinds = @('person', 'agent')
    static [regex]$UuidV4 = [regex]::new('\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\z')
    static [string]$UuidV4Expected = '小文字の16進数のUUID v4(8-4-4-4-12の形式で、3つ目のグループが4で始まるもの)ではありません'

    [string]$Id
    [string]$Time
    [string]$Author
    [string]$AuthorKind
    [object]$State
    [string]$Text
    [long]$Millis

    static [bool] IsBlank([string]$text) { return [Text]::Trim($text).Length -eq 0 }

    static [object] Problem([string]$id, [string]$time, [string]$author, [string]$kind, [object]$state, [string]$text) {
        $isNotPlanned = [Text]::Same($state, 'not_planned')
        if (-not [Reply]::UuidV4.IsMatch($id)) { return @('id', "$([Reply]::UuidV4Expected)($id)") }
        if ($null -eq [Clock]::Millis($time)) { return @('timeUtc', "$([Clock]::Expected)($time)") }
        if ([Reply]::IsBlank($author)) { return @('author.name', '書いた人の名前が空です') }
        if ($isNotPlanned -and [Text]::Same($kind, 'agent')) {
            return @('state', 'エージェントの返信では、状態をnot_plannedにできません。予定なしとしてクローズすると決めるのは利用者だけです')
        }
        if ($isNotPlanned -and [Reply]::IsBlank($text)) { return @('message.text', '予定なしとしてクローズする理由が空です') }
        if ($null -eq $state -and [Reply]::IsBlank($text)) { return @('message.text', '状態を変えない返信の文が空です') }
        return $null
    }

    # 誤りがあれば、項目の名前と誤りの文の組をFailureに残す。
    static [object] Of([Reader]$reader, [string]$id, [string]$time, [string]$author, [string]$kind, [object]$state, [string]$text) {
        $found = [Reply]::Problem($id, $time, $author, $kind, $state, $text)
        if ($null -ne $found) { return $reader.Stop($found) }
        return [Reply]@{ Id = $id; Time = $time; Author = $author; AuthorKind = $kind; State = $state; Text = $text; Millis = [Clock]::Millis($time) }
    }

    static [object] Read([Reader]$reader, [object]$value, [string]$path) {
        $json = $reader.Object($value, $path)
        $person = $reader.Object([Reader]::Field($json, 'author'), "$path.author")
        $newState = [Reader]::Field($json, 'state')
        $newState = if ([Reader]::IsMissing($newState)) { $null } else { $reader.OneOf($newState, [Reply]::States, "$path.state") }
        $replyId = $reader.String([Reader]::Field($json, 'id'), "$path.id")
        $timeUtc = $reader.String([Reader]::Field($json, 'timeUtc'), "$path.timeUtc")
        $name = $reader.String([Reader]::Field($person, 'name'), "$path.author.name")
        $kind = $reader.OneOf([Reader]::Field($person, 'kind'), [Reply]::Kinds, "$path.author.kind")
        $message = $reader.Object([Reader]::Field($json, 'message'), "$path.message")
        $body = $reader.String([Reader]::Field($message, 'text'), "$path.message.text")
        if ($reader.Failed()) { return $null }
        $checked = [Reader]::new()
        $reply = [Reply]::Of($checked, $replyId, $timeUtc, $name, $kind, $newState, $body)
        if ($checked.Failed()) { return $reader.Fail("$path.$($checked.Failure[0])", $checked.Failure[1]) }
        return $reply
    }

    # 時刻とidの順に並べる。
    static [object] Sorted([object[]]$replies) {
        $keys = [string[]]::new($replies.Length)
        for ($at = 0; $at -lt $replies.Length; $at++) { $keys[$at] = ($replies[$at].Millis + 100000000000000).ToString('d20') + $replies[$at].Id }
        return [Text]::SortedBy($keys, $replies)
    }

    # 並べ替えた返信のうち、状態を最後に変えた物を返す。
    static [object] LastChange([object[]]$replies) {
        for ($at = $replies.Length - 1; $at -ge 0; $at--) {
            if ($null -ne $replies[$at].State) { return $replies[$at] }
        }
        return $null
    }

    static [string] StateOf([object[]]$replies) {
        $last = [Reply]::LastChange($replies)
        if ($null -eq $last) { return 'open' }
        return $last.State
    }

    static [object] NotPlannedReason([object[]]$replies) {
        $last = [Reply]::LastChange($replies)
        if ($null -ne $last -and [Text]::Same($last.State, 'not_planned')) { return $last.Text }
        return $null
    }

    # 状態の変え方と時刻の順を確かめて、返信を1つ足す。
    static [object] Append([Reader]$reader, [object[]]$replies, [Reply]$reply) {
        $current = [Reply]::StateOf($replies)
        $isOpen = [Text]::Same($current, 'open')
        if ($null -ne $reply.State -and [Text]::Same($reply.State, 'open') -eq $isOpen) {
            $reachable = if ($isOpen) { 'completed、not_planned' } else { 'open' }
            return $reader.Stop("状態が${current}の指摘は、${reachable}にだけ変えられます")
        }
        if ($replies.Length -gt 0 -and $replies[$replies.Length - 1].Millis -gt $reply.Millis) {
            $last = $replies[$replies.Length - 1].Time
            return $reader.Stop("返信の時刻($($reply.Time))が、この指摘の最後の返信の時刻($last)より前です。時計が合っているかを確かめてください")
        }
        return [Reply]::Sorted([object[]]($replies + $reply))
    }

    [object] ToJson() {
        return [Json]::Defined(@(
                'id', $this.Id,
                'timeUtc', $this.Time,
                'author', [Json]::Defined(@('name', $this.Author, 'kind', $this.AuthorKind)),
                'message', [Json]::Defined(@('text', $this.Text)),
                'state', $this.State
            ))
    }
}

class Finding {
    static [string[]]$Levels = @('error', 'warning', 'note')
    [string]$Guid
    [object]$RuleId
    [string]$Level
    [string]$Message
    [int]$Artifact
    [Region]$Region
    [object]$Fix
    [object[]]$Replies = @()

    [bool] RequiresAction() {
        return -not [Text]::Same($this.Level, 'note') -and [Text]::Same([Reply]::StateOf($this.Replies), 'open')
    }
}

class Criteria {
    [string]$Folder
    [object]$Documents
    [string[]]$Unfinished
}

class Run {
    [string]$Guid
    [string]$ToolName
    [object]$ToolVersion
    [object]$InformationUri
    [string]$StartTime
    [string]$EndTime
    [bool]$Successful
    [object[]]$Rules
    [object]$Criteria
    [object[]]$Artifacts
    [object[]]$Findings
    [object]$Subject

    [int] OpenCount() {
        $count = 0
        foreach ($finding in $this.Findings) { if ($finding.RequiresAction()) { $count++ } }
        return $count
    }

    [int] RuleIndex([string]$id) {
        for ($at = 0; $at -lt $this.Rules.Length; $at++) { if ([Text]::Same($this.Rules[$at].Id, $id)) { return $at } }
        return -1
    }
}

class CriterionRef {
    [string]$File
    [object]$Title
    [bool]$Completed

    # 観点ファイルのパスを、ワークスペース内なら相対パスにそろえる。
    static [object] ReadFile([Reader]$reader, [object]$value, [string]$path, [Store]$store) {
        $text = $reader.NonEmpty($value, $path)
        if ($reader.Failed()) { return $null }
        $normalized = [Paths]::Normalize($text)
        if ([Paths]::IsAbsolute($normalized)) { return $store.Locate($normalized, $true) }
        if ([Paths]::IsSafeRelative($normalized)) { return $normalized }
        return $reader.Fail($path, "観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください($text)")
    }

    static [object] Read([Reader]$reader, [object]$value, [string]$path, [Store]$store) {
        if ($reader.Failed() -or [Reader]::IsMissing($value)) { return $null }
        $json = $reader.Object($value, $path)
        $reader.OnlyKeys($json, @('file', 'title'), $path)
        $name = [CriterionRef]::ReadFile($reader, [Reader]::Field($json, 'file'), "$path.file", $store)
        $text = $reader.OptionalNonEmpty([Reader]::Field($json, 'title'), "$path.title")
        if ($reader.Failed()) { return $null }
        if ($null -ne $text -and $text.Length -gt [CriterionText]::Limit) { return $reader.Fail("$path.title", '1024文字を超えています') }
        return [CriterionRef]@{ File = $name; Title = $text; Completed = $true }
    }
}

# 指摘ファイルに書かれた指摘。
class Draft {
    static [string[]]$Keys = @('file', 'startLine', 'startColumn', 'endLine', 'endColumn', 'level', 'message', 'fix')
    [object]$RuleId
    [string]$Level
    [string]$Message
    [string]$Path
    [Region]$Region
    [object]$Fix
    [string]$Source

    static [object] ReadPath([Reader]$reader, [object]$value, [string]$path) {
        $text = $reader.NonEmpty($value, $path)
        if ($reader.Failed()) { return $null }
        $file = [Paths]::Normalize($text)
        if ([Paths]::IsSafeRelative($file)) { return $file }
        return $reader.Fail($path, "ファイルを相対パスで書いてください($text)")
    }

    static [object] ReadFix([Reader]$reader, [object]$value, [string]$path) {
        if ($reader.Failed() -or [Reader]::IsMissing($value)) { return $null }
        $json = $reader.Object($value, $path)
        $reader.OnlyKeys($json, @('description', 'lines'), $path)
        $description = $reader.NonEmpty([Reader]::Field($json, 'description'), "$path.description")
        $items = $reader.Array([Reader]::Field($json, 'lines'), "$path.lines")
        for ($at = 0; $at -lt $items.Length; $at++) {
            $line = $reader.String($items[$at], "$path.lines[$at]")
            if (-not $reader.Failed() -and [Text]::LineBreak.IsMatch($line)) {
                $null = $reader.Fail("$path.lines[$at]", '1つの要素に改行を含められません。1行を1つの要素として書いてください')
            }
        }
        if ($reader.Failed()) { return $null }
        return [Fix]@{ Description = $description; Lines = [string[]]$items }
    }

    static [object] Read([Reader]$reader, [object]$value, [string]$path, [object]$ruleId) {
        $json = $reader.Object($value, $path)
        $reader.OnlyKeys($json, [Draft]::Keys, $path)
        $file = [Draft]::ReadPath($reader, [Reader]::Field($json, 'file'), "$path.file")
        $null = $reader.Positive([Reader]::Field($json, 'startLine'), "$path.startLine")
        $proposal = [Draft]::ReadFix($reader, [Reader]::Field($json, 'fix'), "$path.fix")
        $severity = [Reader]::Field($json, 'level')
        $severity = if ([Reader]::IsMissing($severity)) { 'warning' } else { $reader.OneOf($severity, [Finding]::Levels, "$path.level") }
        $body = $reader.NonEmpty([Reader]::Field($json, 'message'), "$path.message")
        $place = [Region]::Read($reader, $json, $path)
        if ($reader.Failed()) { return $null }
        return [Draft]@{ RuleId = $ruleId; Level = $severity; Message = $body; Path = $file; Region = $place; Fix = $proposal; Source = $path }
    }

    [object] OutsideChangedLines([object]$changed) {
        if (-not $changed.Contains($this.Path)) {
            return @("$($this.Source): $($this.Path)には変更された行がありません。差分のレビューでは、指摘を変更された行に付けます")
        }
        $lines = $changed[$this.Path]
        $outside = [Span]::Of($this.Region).Outside($lines)
        if ($outside.Length -eq 0) { return @() }
        return @("$($this.Source): $($this.Path)の$([Span]::Describe($outside))行目は変更された行ではありません。$($this.Path)で変更された行は$([Span]::DescribeLines($lines))行目です")
    }

    [object] OutsideSnapshot([string]$contents) {
        if ([Snapshot]::Of($contents).Holds($this.Region)) { return @() }
        return @("$($this.Source): $($this.Path)に指摘の位置($([Span]::Describe(@([Span]::Of($this.Region))))行目)がありません。行と列は、ファイルの行数と各行の長さの範囲内に収めてください")
    }
}

class FindingsFile {
    [object]$Criterion
    [object[]]$Drafts
    [string]$Source

    static [object] Parse([Collections.Generic.List[object]]$errors, [string]$text, [string]$source, [Store]$store) {
        $reader = [Reader]::new()
        $json = $reader.Object($reader.Json($text, $source), $source)
        $reader.OnlyKeys($json, @('$schema', 'criterion', 'findings'), $source)
        $ref = [CriterionRef]::Read($reader, [Reader]::Field($json, 'criterion'), "${source}: criterion", $store)
        $items = $reader.Array([Reader]::Field($json, 'findings'), "${source}: findings")
        if ($reader.Failed()) { $errors.Add($reader.Failure); return $null }
        $ruleId = if ($null -eq $ref) { $null } else { $ref.File }
        $found = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $items.Length; $at++) {
            $each = [Reader]::new()
            $found.Add([Draft]::Read($each, $items[$at], "${source}: findings[$at]", $ruleId))
            if ($each.Failed()) { $errors.Add($each.Failure) }
        }
        return [FindingsFile]@{ Criterion = $ref; Drafts = $found.ToArray(); Source = $source }
    }

    # レビューに使った観点を並べる。観点を使わないレビューでは$nullを返す。
    static [object] Combine([Collections.Generic.List[object]]$errors, [object]$files, [string[]]$unfinished, [Store]$store) {
        $ruled = $unfinished.Length -gt 0
        foreach ($file in $files) { if ($null -ne $file.Criterion) { $ruled = $true } }
        if (-not $ruled) {
            if ($files.get_Count() -gt 1) { $errors.Add('--findings: 観点を使わないレビューでは、指摘ファイルを1つにまとめてください') }
            return $null
        }
        $refs = [Collections.Generic.List[object]]::new()
        $sources = [Collections.Generic.List[string]]::new()
        foreach ($file in $files) {
            if ($null -eq $file.Criterion) {
                $errors.Add("$($file.Source): 観点のあるレビューでは、全ての指摘ファイルにcriterionを書いてください")
            } else {
                $refs.Add($file.Criterion)
                $sources.Add("$($file.Source): criterion.file")
            }
        }
        foreach ($text in $unfinished) {
            $reader = [Reader]::new()
            $name = [CriterionRef]::ReadFile($reader, $text, '--unfinished-criterion', $store)
            if ($reader.Failed()) {
                $errors.Add($reader.Failure)
            } else {
                $refs.Add([CriterionRef]@{ File = $name; Title = $null; Completed = $false })
                $sources.Add('--unfinished-criterion')
            }
        }
        $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        for ($at = 0; $at -lt $refs.get_Count(); $at++) {
            if (-not $seen.Add($refs[$at].File)) { $errors.Add("$($sources[$at]): 観点ファイルが重複しています($($refs[$at].File))") }
        }
        return $refs.ToArray()
    }
}

# 変更の一覧。
class DiffSpec {
    static [string[]]$Statuses = @('added', 'deleted', 'modified', 'renamed', 'copied')
    [DiffState]$Before
    [DiffState]$After
    [object[]]$Changes

    static [object] ReadState([Reader]$reader, [object]$value, [string]$path) {
        $json = $reader.Object($value, $path)
        $name = $reader.OptionalString([Reader]::Field($json, 'label'), "$path.label")
        if ($reader.Failed()) { return $null }
        if ([Text]::Same($name, '')) { $name = $null }
        if (-not $json.Contains('folder')) {
            $reader.OnlyKeys($json, @('repositoryUri', 'revisionId', 'branch', 'label'), $path)
            $revision = [Revision]::Read($reader, $json, $path)
            if ($reader.Failed()) { return $null }
            $revision.RepositoryUri = [Paths]::PublicUri($revision.RepositoryUri)
            return [RevisionState]::new($name, $revision)
        }
        if ($json.Contains('revisionId') -or $json.Contains('repositoryUri') -or $json.Contains('branch')) {
            return $reader.Fail($path, 'folderとリビジョンの項目は、どちらか一方だけを書きます')
        }
        $reader.OnlyKeys($json, @('folder', 'label'), $path)
        $text = $reader.String([Reader]::Field($json, 'folder'), "$path.folder")
        if ($reader.Failed()) { return $null }
        $folder = [Paths]::Normalize($text)
        if ([Paths]::IsWorkspace($folder)) { return [FolderState]::new($name, $folder) }
        return $reader.Fail("$path.folder", "ワークスペース内のフォルダを相対パスで書いてください($text)")
    }

    static [object] ReadPath([Reader]$reader, [object]$value, [string]$path) {
        if ($null -eq $value -or [Reader]::IsMissing($value)) { return $null }
        $text = $reader.String($value, $path)
        if ($reader.Failed()) { return $null }
        $normalized = [Paths]::Normalize($text)
        if ([Paths]::IsSafeRelative($normalized)) { return $normalized }
        return $reader.Fail($path, "状態のフォルダ内のファイルを相対パスで書いてください($text)")
    }

    static [object] ReadChange([Reader]$reader, [object]$value, [string]$path) {
        $json = $reader.Object($value, $path)
        $reader.OnlyKeys($json, @('status', 'before', 'after'), $path)
        $kind = $reader.OneOf([Reader]::Field($json, 'status'), [DiffSpec]::Statuses, "$path.status")
        $old = [DiffSpec]::ReadPath($reader, [Reader]::Field($json, 'before'), "$path.before")
        $new = [DiffSpec]::ReadPath($reader, [Reader]::Field($json, 'after'), "$path.after")
        if ($reader.Failed()) { return $null }
        $pair = [Pair]::Of($kind, $old, $new)
        if ($null -ne $pair) { return $pair }
        if ([Text]::Same($kind, 'added')) { return $reader.Fail($path, 'addedにはafterだけを書きます') }
        if ([Text]::Same($kind, 'deleted')) { return $reader.Fail($path, 'deletedにはbeforeだけを書きます') }
        return $reader.Fail($path, "${kind}にはbeforeとafterの両方を書きます")
    }

    static [object] Parse([Collections.Generic.List[object]]$errors, [string]$text, [string]$source) {
        $reader = [Reader]::new()
        $json = $reader.Object($reader.Json($text, $source), $source)
        $reader.OnlyKeys($json, @('$schema', 'before', 'after', 'changes'), $source)
        $old = [DiffSpec]::ReadState($reader, [Reader]::Field($json, 'before'), "${source}: before")
        $new = [DiffSpec]::ReadState($reader, [Reader]::Field($json, 'after'), "${source}: after")
        $items = $reader.Array([Reader]::Field($json, 'changes'), "${source}: changes")
        if ($reader.Failed()) { $errors.Add($reader.Failure); return $null }
        $found = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $items.Length; $at++) {
            $each = [Reader]::new()
            $change = [DiffSpec]::ReadChange($each, $items[$at], "${source}: changes[$at]")
            if ($each.Failed()) { $errors.Add($each.Failure) } else { $found.Add($change) }
        }
        if ($found.get_Count() -lt $items.Length) { return $null }
        $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        for ($at = 0; $at -lt $found.get_Count(); $at++) {
            if ($null -ne $found[$at].After -and -not $seen.Add($found[$at].After)) {
                $errors.Add("${source}: changes[$at].after: 変更後のファイルパスが複数の変更で重複しています($($found[$at].After))")
            }
        }
        return [DiffSpec]@{ Before = $old; After = $new; Changes = $found.ToArray() }
    }
}

# スナップショットを取るファイル。
class Need {
    [object]$Side
    [string]$Path
    [string]$File
    [Collections.Generic.List[string]]$Sources = [Collections.Generic.List[string]]::new()
}

# 指摘のあるファイルと、その変更の両側を、スナップショットを取るファイルとして並べる。
class Plan {
    [object[]]$Needs
    [int[]]$DraftNeeds
    [object[]]$Pairs

    static [string] AddNeed([object]$found, [object]$side, [string]$path, [string]$source, [object]$diff) {
        $key = "$side/$path"
        if (-not $found.Contains($key)) {
            $folder = if ($null -eq $diff) { '' } else { $diff.Folders[$side] }
            $found.Add($key, [Need]@{ Side = $side; Path = $path; File = [Paths]::Join($folder, $path) })
        }
        $found[$key].Sources.Add($source)
        return $key
    }

    static [Plan] Of([object[]]$drafts, [object]$diff) {
        $found = [Json]::Object()
        $side = if ($null -eq $diff) { $null } else { 'after' }
        $used = [Collections.Generic.List[int]]::new()
        $draftKeys = [Collections.Generic.List[string]]::new()
        $changes = if ($null -eq $diff) { $null } else { [Plan]::ChangesByAfter($diff.Spec.Changes) }
        foreach ($draft in $drafts) {
            $draftKeys.Add([Plan]::AddNeed($found, $side, $draft.Path, $draft.Source, $diff))
            if ($null -ne $changes -and $changes.Contains($draft.Path) -and -not $used.Contains($changes[$draft.Path])) { $used.Add($changes[$draft.Path]) }
        }
        $keyed = [Collections.Generic.List[object]]::new()
        foreach ($at in $used) {
            $change = $diff.Spec.Changes[$at]
            $source = "$($diff.ChangesFile): changes[$at]"
            $old = if ($null -eq $change.Before) { $null } else { [Plan]::AddNeed($found, 'before', $change.Before, $source, $diff) }
            $keyed.Add(@($change.Status, $old, [Plan]::AddNeed($found, 'after', $change.After, $source, $diff)))
        }
        $ordered = [Text]::Sorted($found.get_Keys())
        $indexOf = [Json]::Object()
        $list = [Collections.Generic.List[object]]::new()
        foreach ($key in $ordered) {
            $indexOf.Add($key, $list.get_Count())
            $list.Add($found[$key])
        }
        $byAfter = [Collections.Generic.SortedDictionary[int, object]]::new()
        foreach ($item in $keyed) {
            $old = if ($null -eq $item[1]) { $null } else { $indexOf[$item[1]] }
            $byAfter.Add($indexOf[$item[2]], [Pair]::Of($item[0], $old, $indexOf[$item[2]]))
        }
        $findingAt = [int[]]::new($draftKeys.get_Count())
        for ($at = 0; $at -lt $findingAt.Length; $at++) { $findingAt[$at] = $indexOf[$draftKeys[$at]] }
        return [Plan]@{ Needs = $list.ToArray(); DraftNeeds = $findingAt; Pairs = [object[]]@($byAfter.Values) }
    }

    static [object] ChangesByAfter([object[]]$changes) {
        $byAfter = [Json]::Object()
        for ($at = 0; $at -lt $changes.Length; $at++) {
            if ($null -ne $changes[$at].After) { $byAfter.Add($changes[$at].After, $at) }
        }
        return $byAfter
    }
}

# 結果ファイルの文を作る。
class SarifWriter {
    [Run]$Run
    [bool]$IsDiff
    SarifWriter([Run]$run) { $this.Run = $run; $this.IsDiff = $run.Subject -is [DiffSubject] }

    static [string] Role([string]$status) { if ([Text]::Same($status, 'copied')) { return 'added' } else { return $status } }

    static [string] Escape([string]$text) { return $text.Replace('{', '{{').Replace('}', '}}') }

    static [object] Message([object]$text) {
        if ($null -eq $text) { return $null }
        return [Json]::Defined(@('text', [SarifWriter]::Escape($text)))
    }

    static [string] Fenced([string]$text, [string]$info) {
        $longest = 2
        foreach ($run in [regex]::Matches($text, '`+')) { $longest = [math]::Max($longest, $run.Length) }
        $fence = '`' * ($longest + 1)
        return "$fence$info`n$text`n$fence"
    }

    static [string] BaseId([object]$side) {
        if ($null -eq $side) { return '%SRCROOT%' }
        if ([Text]::Same($side, 'before')) { return 'BEFORE' }
        return 'AFTER'
    }

    static [object] Location([object]$side, [string]$path) {
        return [Json]::Defined(@('uri', [Paths]::ToUri($path), 'uriBaseId', [SarifWriter]::BaseId($side)))
    }

    static [object] FolderLocation([string]$folder) {
        return [Json]::Defined(@('uri', [Paths]::FolderUri($folder), 'uriBaseId', '%SRCROOT%'))
    }

    static [object] InReviewRun([string]$key, [object]$value) {
        return [Json]::Defined(@('reviewRun', [Json]::Defined(@($key, $value))))
    }

    [object] RuleJson([Rule]$rule) {
        $help = $null
        if ($null -ne $this.Run.Criteria -and $this.Run.Criteria.Documents.Contains($rule.Id)) {
            $summary = if ($null -ne $rule.FullDescription) { $rule.FullDescription } elseif ($null -ne $rule.ShortDescription) { $rule.ShortDescription } else { $rule.Id }
            $body = [SarifWriter]::Fenced($this.Run.Criteria.Documents[$rule.Id], 'markdown')
            $help = [Json]::Defined(@('text', [SarifWriter]::Escape($summary), 'markdown', [SarifWriter]::Escape($body)))
        }
        return [Json]::Defined(@(
                'id', $rule.Id,
                'shortDescription', [SarifWriter]::Message($rule.ShortDescription),
                'fullDescription', [SarifWriter]::Message($rule.FullDescription),
                'helpUri', $rule.HelpUri,
                'help', $help
            ))
    }

    [object] DriverJson() {
        $list = [Collections.Generic.List[object]]::new()
        foreach ($rule in $this.Run.Rules) { $list.Add($this.RuleJson($rule)) }
        return [Json]::Defined(@(
                'name', $this.Run.ToolName,
                'version', $this.Run.ToolVersion,
                'fullName', "$($this.Run.ToolName) $($this.Run.ToolVersion)",
                'rules', $list.ToArray()
            ))
    }

    [object] InvocationJson() {
        $notifications = [Collections.Generic.List[object]]::new()
        if ($null -ne $this.Run.Criteria) {
            foreach ($id in $this.Run.Criteria.Unfinished) {
                $notifications.Add([Json]::Defined(@(
                            'level', 'error',
                            'message', [Json]::Defined(@('text', 'この観点のレビューを終えていません')),
                            'associatedRule', [Json]::Defined(@('id', $id, 'index', $this.Run.RuleIndex($id)))
                        )))
            }
        }
        return [Json]::Defined(@(
                'executionSuccessful', $this.Run.Successful,
                'startTimeUtc', $this.Run.StartTime,
                'endTimeUtc', $this.Run.EndTime,
                'toolExecutionNotifications', $notifications.ToArray()
            ))
    }

    static [object] StateJson([DiffState]$state) {
        $json = if ($state -is [FolderState]) { [SarifWriter]::FolderLocation($state.Folder) } else { [Json]::Object() }
        if ($null -ne $state.Label) { $json.Add('description', [SarifWriter]::Message($state.Label)) }
        return $json
    }

    [object] BasesJson() {
        $bases = [Json]::Object()
        if ($null -ne $this.Run.Criteria) { $bases.Add('CRITERIA', [SarifWriter]::FolderLocation($this.Run.Criteria.Folder)) }
        if ($this.IsDiff) {
            $bases.Add('BEFORE', [SarifWriter]::StateJson($this.Run.Subject.Before))
            $bases.Add('AFTER', [SarifWriter]::StateJson($this.Run.Subject.After))
        }
        if ($bases.get_Count() -eq 0) { return $null }
        return $bases
    }

    [object] ProvenanceJson() {
        if (-not $this.IsDiff -or $this.Run.Subject.After -isnot [RevisionState]) { return $null }
        $revision = $this.Run.Subject.After.Revision.ToJson()
        return [object[]]@([Json]::With($revision, 'mappedTo', [Json]::Defined(@('uriBaseId', 'AFTER'))))
    }

    [object] PropertiesJson() {
        if (-not $this.IsDiff -or $this.Run.Subject.Before -isnot [RevisionState]) { return $null }
        return [SarifWriter]::InReviewRun('baseRevision', $this.Run.Subject.Before.Revision.ToJson())
    }

    [object] PairOf([Artifact]$artifact, [int]$at) {
        if (-not $this.IsDiff -or -not [Text]::Same($artifact.Side, 'after')) { return $null }
        foreach ($pair in $this.Run.Subject.Pairs) { if ($pair.After -eq $at) { return $pair } }
        return $null
    }

    [object] ArtifactJson([Artifact]$artifact, [int]$at) {
        $pair = $this.PairOf($artifact, $at)
        $isScanned = if ($this.IsDiff) { $null -ne $pair } else { [Text]::IsOneOf($artifact.Path, $this.Run.Subject.Files) }
        $hasFinding = $false
        foreach ($finding in $this.Run.Findings) { if ($finding.Artifact -eq $at) { $hasFinding = $true; break } }
        $roles = [Collections.Generic.List[object]]::new()
        if ($isScanned) { $roles.Add('analysisTarget') } elseif ($hasFinding) { $roles.Add('resultFile') }
        if ([Text]::Same($artifact.Side, 'after')) { $roles.Add($(if ($null -eq $pair) { 'unmodified' } else { [SarifWriter]::Role($pair.Status) })) }
        $previous = $null
        if ($null -ne $pair -and $null -ne $pair.Before) {
            $source = $this.Run.Artifacts[$pair.Before]
            $location = [Json]::With([SarifWriter]::Location($source.Side, $source.Path), 'index', $pair.Before)
            $previous = [SarifWriter]::InReviewRun('previous', $location)
        }
        $json = [Json]::Defined(@('location', [SarifWriter]::Location($artifact.Side, $artifact.Path)))
        if ($roles.get_Count() -gt 0) { $json.Add('roles', $roles.ToArray()) }
        $json.Add('contents', [Json]::Defined(@('text', $artifact.Contents)))
        if ($null -ne $previous) { $json.Add('properties', $previous) }
        return $json
    }

    # スナップショットを取らずに、レビューしたことだけを残すファイル。
    [void] AddPathEntries([Collections.Generic.List[object]]$entries) {
        $snapshots = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($artifact in $this.Run.Artifacts) { $null = $snapshots.Add($artifact.Path) }
        $directories = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($target in $this.Run.Subject.Targets) { if ($target.Directory) { $null = $directories.Add($target.Path) } }
        $names = [Collections.Generic.HashSet[string]]::new($directories, [StringComparer]::Ordinal)
        foreach ($file in $this.Run.Subject.Files) { $null = $names.Add($file) }
        foreach ($path in [Text]::Sorted($names)) {
            if ($snapshots.Contains($path)) { continue }
            $roles = [object[]]$(if ($directories.Contains($path)) { 'analysisTarget', 'directory' } else { 'analysisTarget' })
            $entries.Add([Json]::Defined(@('location', [SarifWriter]::Location($null, $path), 'roles', $roles)))
        }
    }

    [void] AddChangeEntries([Collections.Generic.List[object]]$entries) {
        $snapshots = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($pair in $this.Run.Subject.Pairs) { if ($null -ne $pair.After) { $null = $snapshots.Add($this.Run.Artifacts[$pair.After].Path) } }
        foreach ($change in $this.Run.Subject.Changes) {
            if ($null -eq $change.After) {
                $entries.Add([Json]::Defined(@('location', [SarifWriter]::Location('before', $change.Before), 'roles', [object[]]@('analysisTarget', 'deleted'))))
            } elseif (-not $snapshots.Contains($change.After)) {
                $previous = if ($null -ne $change.Before) { [SarifWriter]::InReviewRun('previous', [SarifWriter]::Location('before', $change.Before)) }
                $entries.Add([Json]::Defined(@(
                            'location', [SarifWriter]::Location('after', $change.After),
                            'roles', [object[]]@('analysisTarget', [SarifWriter]::Role($change.Status)),
                            'properties', $previous
                        )))
            }
        }
    }

    static [object] Suppressions([object[]]$replies) {
        $reason = [Reply]::NotPlannedReason($replies)
        if ($null -eq $reason) { return [object[]]@() }
        return [object[]]@([Json]::Defined(@('kind', 'external', 'status', 'accepted', 'justification', $reason)))
    }

    [object] FixesJson([Finding]$finding, [Artifact]$artifact, [object]$location) {
        if ($null -eq $finding.Fix) { return $null }
        $region, $inserted = [Snapshot]::Of($artifact.Contents).Replacement([Span]::Of($finding.Region), $finding.Fix.Lines)
        $replacement = [Json]::Defined(@('deletedRegion', $region.ToJson(), 'insertedContent', [Json]::Defined(@('text', $inserted))))
        $change = [Json]::Defined(@('artifactLocation', $location, 'replacements', [object[]]@($replacement)))
        return [object[]]@([Json]::Defined(@('description', [SarifWriter]::Message($finding.Fix.Description), 'artifactChanges', [object[]]@($change))))
    }

    [object] ResultJson([Finding]$finding) {
        $artifact = $this.Run.Artifacts[$finding.Artifact]
        $location = [Json]::With([SarifWriter]::Location($artifact.Side, $artifact.Path), 'index', $finding.Artifact)
        $physical = [Json]::Defined(@('artifactLocation', $location, 'region', $finding.Region.ToJson()))
        return [Json]::Defined(@(
                'guid', $finding.Guid,
                'ruleId', $finding.RuleId,
                'ruleIndex', $(if ($null -ne $finding.RuleId) { $this.Run.RuleIndex($finding.RuleId) }),
                'level', $finding.Level,
                'message', [SarifWriter]::Message($finding.Message),
                'locations', [object[]]@([Json]::Defined(@('physicalLocation', $physical))),
                'fixes', $this.FixesJson($finding, $artifact, $location),
                'suppressions', [SarifWriter]::Suppressions($finding.Replies)
            ))
    }

    [string] Render() {
        $entries = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $this.Run.Artifacts.Length; $at++) { $entries.Add($this.ArtifactJson($this.Run.Artifacts[$at], $at)) }
        if ($this.IsDiff) { $this.AddChangeEntries($entries) } else { $this.AddPathEntries($entries) }
        $results = [Collections.Generic.List[object]]::new()
        foreach ($finding in $this.Run.Findings) { $results.Add($this.ResultJson($finding)) }
        $json = [Json]::Defined(@(
                'tool', [Json]::Defined(@('driver', $this.DriverJson())),
                'automationDetails', [Json]::Defined(@('guid', $this.Run.Guid)),
                'invocations', [object[]]@($this.InvocationJson()),
                'originalUriBaseIds', $this.BasesJson(),
                'versionControlProvenance', $this.ProvenanceJson(),
                'columnKind', 'utf16CodeUnits',
                'artifacts', $entries.ToArray(),
                'results', $results.ToArray(),
                'properties', $this.PropertiesJson()
            ))
        return [Json]::Text([Json]::Defined(@(
                    '$schema', 'https://json.schemastore.org/sarif-2.1.0.json',
                    'version', '2.1.0',
                    'runs', [object[]]@($json),
                    'properties', [SarifWriter]::InReviewRun('formatVersion', [SarifReader]::FormatVersion)
                ))) + "`n"
    }
}

# 結果ファイルのartifactsの要素。
class Entry {
    [string]$Path
    [object]$Side
    [object[]]$Roles
    [object]$Contents
    [object]$PreviousPath
    [object]$PreviousIndex
    [object]$Snapshot

    [bool] Has([string]$role) { return [Array]::IndexOf($this.Roles, $role) -ge 0 }

    [object] ChangeRole() {
        foreach ($role in 'added', 'modified', 'renamed') { if ($this.Has($role)) { return $role } }
        return $null
    }

    [string] StatusOf([string]$role) {
        if ([Text]::Same($role, 'added') -and $null -ne $this.PreviousPath) { return 'copied' }
        return $role
    }
}

# 結果ファイルを読む。
class SarifReader {
    static [long]$FormatVersion = 3
    static [string]$Driver = 'runs[0].tool.driver'
    static [string]$Invocation = 'runs[0].invocations[0]'
    static [string]$Notifications = 'runs[0].invocations[0].toolExecutionNotifications'
    static [string]$CriteriaPath = 'runs[0].originalUriBaseIds.CRITERIA'
    static [regex]$Placeholder = [regex]::new('\{\{|\}\}|\{([0-9]+)\}')
    static [regex]$Guid = [regex]::new('\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z')

    [Reader]$Reader
    [object]$Json
    [bool]$IsDiff = $false
    [bool]$HasCriteria = $false
    [Collections.Generic.List[object]]$Entries = [Collections.Generic.List[object]]::new()
    [Collections.Generic.List[object]]$Artifacts = [Collections.Generic.List[object]]::new()
    [Collections.Generic.List[object]]$Rules = [Collections.Generic.List[object]]::new()
    [object]$Documents = [Json]::Object()

    SarifReader([Reader]$reader) { $this.Reader = $reader }

    static [object] Props([object]$json) { return [Reader]::Field([Reader]::Field($json, 'properties'), 'reviewRun') }

    [object] Single([object]$value, [string]$path) {
        $items = $this.Reader.Array($value, $path)
        if ($this.Reader.Failed()) { return $null }
        if ($items.Length -eq 1) { return $items[0] }
        return $this.Reader.Fail($path, '要素が1つではありません')
    }

    [object] Message([object]$value, [string]$path, [string]$format) {
        $source = $this.Reader.Object($value, $path)
        $text = $this.Reader.String([Reader]::Field($source, $format), "$path.$format")
        $values = $this.Reader.Strings([Reader]::Field($source, 'arguments'), "$path.arguments")
        if ($this.Reader.Failed() -or $text.IndexOfAny([char[]]'{}') -lt 0) { return $text }
        $out = [Text.StringBuilder]::new()
        $start = 0
        foreach ($found in [SarifReader]::Placeholder.Matches($text)) {
            $null = $out.Append($text, $start, $found.Index - $start)
            $start = $found.Index + $found.Length
            if (-not $found.Groups[1].Success) { $null = $out.Append($found.Value[0]); continue }
            $at = [Text]::ToNumber($found.Groups[1].Value)
            if ($at -ge $values.Length) { return $this.Reader.Fail("$path.arguments", "$($found.Value)に対応する要素がありません") }
            $null = $out.Append([string]$values[$at])
        }
        return $out.Append($text, $start, $text.Length - $start).ToString()
    }

    [object] OptionalMessage([object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return $null }
        return $this.Message($value, $path, 'text')
    }

    static [object] Unfenced([string]$block, [string]$info) {
        $fence = [regex]::Match($block, '\A`{3,}')
        $start = $fence.Length + $info.Length + 1
        $length = $block.Length - $fence.Length - 1 - $start
        if (-not $fence.Success -or $length -lt 0) { return $null }
        $text = $block.Substring($start, $length)
        if ([Text]::Same([SarifWriter]::Fenced($text, $info), $block)) { return $text }
        return $null
    }

    [void] ReadRule([object]$value, [string]$path) {
        $source = $this.Reader.Object($value, $path)
        $short = $this.OptionalMessage([Reader]::Field($source, 'shortDescription'), "$path.shortDescription")
        $full = $this.OptionalMessage([Reader]::Field($source, 'fullDescription'), "$path.fullDescription")
        $uri = $this.Reader.OptionalString([Reader]::Field($source, 'helpUri'), "$path.helpUri")
        $id = $this.Reader.String([Reader]::Field($source, 'id'), "$path.id")
        $help = $this.Reader.OptionalObject([Reader]::Field($source, 'help'), "$path.help")
        if (-not $this.Reader.Failed() -and $this.HasCriteria -and $null -ne $help -and $help.Contains('markdown')) {
            $markdown = $this.Message($help, "$path.help", 'markdown')
            $body = if ($this.Reader.Failed()) { '' } else { [SarifReader]::Unfenced($markdown, 'markdown') }
            if ($null -eq $body) { $null = $this.Reader.Fail("$path.help.markdown", '観点ファイルの本文を、言語名markdownのコードブロックに入れていません') }
            if (-not $this.Reader.Failed()) { $this.Documents[$id] = $body }
        }
        if (-not $this.Reader.Failed()) { $this.Rules.Add([Rule]@{ Id = $id; ShortDescription = $short; FullDescription = $full; HelpUri = $uri }) }
    }

    [void] CheckRuleIndex([object]$at, [string]$id, [string]$path) {
        if ($this.Reader.Failed() -or $null -eq $at) { return }
        if ($at -lt $this.Rules.get_Count() -and [Text]::Same($this.Rules[[int]$at].Id, $id)) { return }
        $null = $this.Reader.Fail($path, "tool.driver.rulesの${id}を指していません")
    }

    [object] ReadUnfinished([object]$source) {
        $path = [SarifReader]::Notifications
        $items = $this.Reader.OptionalArray([Reader]::Field($source, 'toolExecutionNotifications'), $path)
        $unfinished = [Collections.Generic.List[string]]::new()
        for ($at = 0; $at -lt $items.Length; $at++) {
            $notification = $this.Reader.Object($items[$at], "${path}[$at]")
            $rulePath = "${path}[$at].associatedRule"
            $rule = $this.Reader.Object([Reader]::Field($notification, 'associatedRule'), $rulePath)
            $id = $this.Reader.NonEmpty([Reader]::Field($rule, 'id'), "$rulePath.id")
            $this.CheckRuleIndex($this.Reader.OptionalIndex([Reader]::Field($rule, 'index'), "$rulePath.index"), $id, "$rulePath.index")
            $unfinished.Add($id)
        }
        if ($unfinished.get_Count() -gt 0 -and -not $this.HasCriteria) {
            $null = $this.Reader.Fail($path, 'originalUriBaseIds.CRITERIAの無い実行に、未完了の観点の通知があります')
        }
        return $unfinished.ToArray()
    }

    [void] ReadPrevious([Entry]$entry, [object]$value, [string]$path) {
        if ([Reader]::IsMissing($value)) { return }
        $location = $this.Reader.Object($value, $path)
        $base = $this.Reader.String([Reader]::Field($location, 'uriBaseId'), "$path.uriBaseId")
        if (-not $this.Reader.Failed() -and -not [Text]::Same($base, 'BEFORE')) { $null = $this.Reader.Fail("$path.uriBaseId", "BEFOREではありません($base)") }
        $file = [Paths]::FromUri($this.Reader, [Reader]::Field($location, 'uri'), "$path.uri")
        if (-not $this.Reader.Failed() -and -not [Paths]::IsSafeRelative($file)) { $null = $this.Reader.Fail("$path.uri", "${base}内を指す相対パスではありません($file)") }
        $entry.PreviousIndex = $this.Reader.OptionalIndex([Reader]::Field($location, 'index'), "$path.index")
        $entry.PreviousPath = $file
    }

    [object] SideOf([string]$base, [string]$path) {
        if (-not $this.IsDiff) {
            if (-not [Text]::Same($base, '%SRCROOT%')) { $null = $this.Reader.Fail($path, "%SRCROOT%ではありません($base)") }
            return $null
        }
        if ([Text]::Same($base, 'BEFORE')) { return 'before' }
        if ([Text]::Same($base, 'AFTER')) { return 'after' }
        return $this.Reader.Fail($path, "BEFOREかAFTERではありません($base)")
    }

    [void] ReadEntry([object]$value, [string]$path) {
        $source = $this.Reader.Object($value, $path)
        $location = $this.Reader.Object([Reader]::Field($source, 'location'), "$path.location")
        $base = $this.Reader.String([Reader]::Field($location, 'uriBaseId'), "$path.location.uriBaseId")
        if ($this.Reader.Failed()) { return }
        $entry = [Entry]::new()
        $entry.Side = $this.SideOf($base, "$path.location.uriBaseId")
        $file = [Paths]::FromUri($this.Reader, [Reader]::Field($location, 'uri'), "$path.location.uri")
        $contents = $this.Reader.OptionalObject([Reader]::Field($source, 'contents'), "$path.contents")
        if ($null -ne $contents) { $entry.Contents = $this.Reader.String([Reader]::Field($contents, 'text'), "$path.contents.text") }
        if ($this.Reader.Failed()) { return }
        $isInside = if ($null -eq $contents) { [Paths]::IsWorkspace($file) } else { [Paths]::IsSafeRelative($file) }
        if (-not $isInside) { $null = $this.Reader.Fail("$path.location.uri", "${base}内を指す相対パスではありません($file)") }
        $entry.Path = $file
        $entry.Roles = $this.Reader.Strings([Reader]::Field($source, 'roles'), "$path.roles")
        $this.ReadPrevious($entry, [Reader]::Field([SarifReader]::Props($source), 'previous'), "$path.properties.reviewRun.previous")
        if ($null -ne $contents) {
            $entry.Snapshot = $this.Artifacts.get_Count()
            $this.Artifacts.Add([Artifact]@{ Side = $entry.Side; Path = $file; Contents = $entry.Contents })
        }
        $this.Entries.Add($entry)
    }

    # contents.textのある要素を指す添字から、スナップショットの添字を返す。
    [object] SnapshotAt([object]$value, [string]$path) {
        $at = $this.Reader.Index($value, $path)
        if ($this.Reader.Failed()) { return $null }
        if ($at -ge $this.Entries.get_Count()) { return $this.Reader.Fail($path, 'artifactsの範囲外です') }
        $found = $this.Entries[[int]$at].Snapshot
        if ($null -eq $found) { return $this.Reader.Fail($path, "artifacts[$([Text]::Number($at))]にcontents.textがありません") }
        return $found
    }

    [object] Reference([object]$value, [string]$path, [bool]$indexed) {
        $source = $this.Reader.Object($value, $path)
        $base = $this.Reader.String([Reader]::Field($source, 'uriBaseId'), "$path.uriBaseId")
        $file = [Paths]::FromUri($this.Reader, [Reader]::Field($source, 'uri'), "$path.uri")
        if ($this.Reader.Failed()) { return $null }
        if (-not $indexed -and -not $source.Contains('index')) {
            for ($at = 0; $at -lt $this.Entries.get_Count(); $at++) { if ($this.Matches($at, $file, $base)) { return $at } }
            return $this.Reader.Fail($path, "uriとuriBaseIdの指すファイルがartifactsにありません($base $file)")
        }
        $given = $this.Reader.Index([Reader]::Field($source, 'index'), "$path.index")
        if ($this.Reader.Failed()) { return $null }
        if ($given -ge $this.Entries.get_Count()) { return $this.Reader.Fail("$path.index", 'artifactsの範囲外です') }
        return $this.CheckReference($given, $file, $base, $path)
    }

    [object] CheckReference([long]$given, [string]$file, [string]$base, [string]$path) {
        if ($this.Matches($given, $file, $base)) { return [int]$given }
        return $this.Reader.Fail($path, "uriとuriBaseIdが、indexの指すartifacts[$given]と違います($base $file)")
    }

    [bool] Matches([int]$at, [string]$file, [string]$base) {
        return [Text]::Same($this.Entries[$at].Path, $file) -and [Text]::Same([SarifWriter]::BaseId($this.Entries[$at].Side), $base)
    }

    [object] RegionIn([object]$value, [string]$path, [object]$contents) {
        $region = [Region]::Read($this.Reader, $value, $path)
        if ($this.Reader.Failed() -or $null -eq $contents -or [Snapshot]::Of($contents).Holds($region)) { return $region }
        return $this.Reader.Fail($path, 'スナップショットの範囲外です。行と列は、スナップショットの行数と各行の長さ(UTF-16コード単位)の範囲内に収めてください')
    }

    [object] ReadReplies([object]$source, [string]$path) {
        $repliesPath = "$path.properties.reviewRun.replies"
        $items = $this.Reader.OptionalArray([Reader]::Field([SarifReader]::Props($source), 'replies'), $repliesPath)
        $replies = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $items.Length -and -not $this.Reader.Failed(); $at++) { $replies.Add([Reply]::Read($this.Reader, $items[$at], "${repliesPath}[$at]")) }
        if ($this.Reader.Failed()) { return $null }
        $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        for ($at = 0; $at -lt $replies.get_Count(); $at++) {
            if (-not $seen.Add($replies[$at].Id)) { return $this.Reader.Fail("${repliesPath}[$at].id", '前の返信と同じidです') }
        }
        return [Reply]::Sorted($replies.ToArray())
    }

    static [bool] IsManagedSuppression([object]$value) {
        return [Text]::Same([Reader]::Field($value, 'kind'), 'external') -and [Text]::Same([Reader]::Field($value, 'status'), 'accepted')
    }

    [void] CheckSuppressions([object]$source, [string]$path, [object]$replies) {
        $suppressionsPath = "$path.suppressions"
        $items = $this.Reader.OptionalArray([Reader]::Field($source, 'suppressions'), $suppressionsPath)
        $managed = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $items.Length; $at++) {
            if (-not [SarifReader]::IsManagedSuppression($items[$at])) { continue }
            $managed.Add($this.Reader.String([Reader]::Field($items[$at], 'justification'), "${suppressionsPath}[$at].justification"))
        }
        if ($this.Reader.Failed()) { return }
        $reason = [Reply]::NotPlannedReason($replies)
        if ($null -eq $reason) {
            if ($managed.get_Count() -gt 0) { $null = $this.Reader.Fail($suppressionsPath, '予定なしとしてクローズしていない指摘に抑制があります') }
        } elseif ($managed.get_Count() -ne 1 -or -not [Text]::Same($managed[0], $reason)) {
            $null = $this.Reader.Fail($suppressionsPath, '最後に予定なしとしてクローズした返信の理由と一致する抑制要素が1件ではありません')
        }
    }

    # 指摘の行を丸ごと置き換える、1か所だけの修正案なら返す。
    [object] ReadFixes([object]$value, [string]$path, [int]$entry, [Region]$region) {
        $fixes = $this.Reader.OptionalArray($value, $path)
        $supported = $null
        for ($at = 0; $at -lt $fixes.Length; $at++) {
            $fix = $this.Reader.Object($fixes[$at], "${path}[$at]")
            $description = $this.OptionalMessage([Reader]::Field($fix, 'description'), "${path}[$at].description")
            $changes = $this.Reader.Array([Reader]::Field($fix, 'artifactChanges'), "${path}[$at].artifactChanges")
            for ($changeAt = 0; $changeAt -lt $changes.Length; $changeAt++) {
                $found = $this.ReadFixChange($changes[$changeAt], "${path}[$at].artifactChanges[$changeAt]", $entry, $region)
                if ($null -ne $found -and $null -ne $description -and $fixes.Length -eq 1 -and $changes.Length -eq 1) {
                    $supported = [Fix]@{ Description = $description; Lines = $found }
                }
            }
        }
        return $supported
    }

    [object] ReadFixChange([object]$value, [string]$path, [int]$entry, [Region]$region) {
        $change = $this.Reader.Object($value, $path)
        $at = $this.Reference([Reader]::Field($change, 'artifactLocation'), "$path.artifactLocation", $false)
        $items = $this.Reader.Array([Reader]::Field($change, 'replacements'), "$path.replacements")
        if ($this.Reader.Failed()) { return $null }
        $contents = $this.Entries[$at].Contents
        $lines = $null
        for ($itemAt = 0; $itemAt -lt $items.Length; $itemAt++) {
            $itemPath = "$path.replacements[$itemAt]"
            $item = $this.Reader.Object($items[$itemAt], $itemPath)
            $content = $this.Reader.OptionalObject([Reader]::Field($item, 'insertedContent'), "$itemPath.insertedContent")
            $deleted = $this.RegionIn([Reader]::Field($item, 'deletedRegion'), "$itemPath.deletedRegion", $contents)
            if ($null -eq $content) { continue }
            $text = $this.Reader.String([Reader]::Field($content, 'text'), "$itemPath.insertedContent.text")
            if (-not $this.Reader.Failed() -and $items.Length -eq 1 -and $at -eq $entry) {
                $lines = [Snapshot]::Of($contents).ReplacedLines([Span]::Of($region), $deleted, $text)
            }
        }
        return $lines
    }

    [object] ReadFindingRule([object]$source, [string]$path) {
        $value = [Reader]::Field($source, 'ruleId')
        if ($this.Rules.get_Count() -gt 0) {
            $id = $this.Reader.NonEmpty($value, "$path.ruleId")
            $this.CheckRuleIndex($this.Reader.OptionalIndex([Reader]::Field($source, 'ruleIndex'), "$path.ruleIndex"), $id, "$path.ruleIndex")
            return $id
        }
        $id = $this.Reader.OptionalNonEmpty($value, "$path.ruleId")
        if (-not $this.Reader.Failed() -and $null -eq $id -and $source.Contains('ruleIndex')) {
            $null = $this.Reader.Fail("$path.ruleIndex", 'ruleIdが無い指摘には書けません')
        }
        return $id
    }

    [object] ReadFinding([object]$value, [string]$path) {
        $source = $this.Reader.Object($value, $path)
        $ruleId = $this.ReadFindingRule($source, $path)
        $location = $this.Reader.Object($this.Single([Reader]::Field($source, 'locations'), "$path.locations"), "$path.locations[0]")
        $physicalPath = "$path.locations[0].physicalLocation"
        $physical = $this.Reader.Object([Reader]::Field($location, 'physicalLocation'), $physicalPath)
        $entry = $this.Reference([Reader]::Field($physical, 'artifactLocation'), "$physicalPath.artifactLocation", $true)
        $found = $this.SnapshotAt([long]$entry, "$physicalPath.artifactLocation.index")
        if ($this.Reader.Failed()) { return $null }
        if ([Text]::Same($this.Entries[$entry].Side, 'before')) { return $this.Reader.Fail("$physicalPath.artifactLocation", '変更前のファイル(BEFORE)を指しています。差分のレビューの指摘は、変更後のファイル(AFTER)に付けてください') }
        $region = $this.RegionIn([Reader]::Field($physical, 'region'), "$physicalPath.region", $this.Artifacts[$found].Contents)
        $id = $this.Reader.String([Reader]::Field($source, 'guid'), "$path.guid")
        if (-not $this.Reader.Failed() -and -not [SarifReader]::Guid.IsMatch($id)) { $null = $this.Reader.Fail("$path.guid", '小文字の16進数のUUID(8-4-4-4-12の形式)ではありません') }
        $level = $this.Reader.OneOf([Reader]::Field($source, 'level'), [Finding]::Levels, "$path.level")
        $message = $this.Message([Reader]::Field($source, 'message'), "$path.message", 'text')
        if ($this.Reader.Failed()) { return $null }
        $fix = $this.ReadFixes([Reader]::Field($source, 'fixes'), "$path.fixes", $entry, $region)
        $replies = $this.ReadReplies($source, $path)
        if ($this.Reader.Failed()) { return $null }
        $this.CheckSuppressions($source, $path, $replies)
        return [Finding]@{ Guid = $id; RuleId = $ruleId; Level = $level; Message = $message; Artifact = $found; Region = $region; Fix = $fix; Replies = $replies }
    }

    [object] ReadFolder([object]$value, [string]$path) {
        $uri = $this.Reader.NonEmpty($value, $path)
        if ($this.Reader.Failed()) { return $null }
        if (-not [Text]::Same($uri, './') -and [Text]::Ends($uri, '/')) { $uri = $uri.Substring(0, $uri.Length - 1) }
        $folder = if ($uri.Length -eq 0) { '' } else { [Paths]::FromUri($this.Reader, $uri, $path) }
        if ($this.Reader.Failed() -or [Paths]::IsWorkspace($folder)) { return $folder }
        return $this.Reader.Fail($path, "ワークスペース内のフォルダを指す相対パスではありません($folder)")
    }

    # uriのある状態はフォルダ、無い状態はリビジョンである。フォルダの状態には、リビジョンを書けない。
    [object] ReadState([object]$bases, [string]$name, [string]$revisionPath, [object]$revision) {
        $path = "runs[0].originalUriBaseIds.$name"
        $source = $this.Reader.Object([Reader]::Field($bases, $name), $path)
        $label = $this.OptionalMessage([Reader]::Field($source, 'description'), "$path.description")
        $uri = [Reader]::Field($source, 'uri')
        $folder = if ([Reader]::IsMissing($uri)) { $null } else { $this.ReadFolder($uri, "$path.uri") }
        if ($this.Reader.Failed()) { return $null }
        if ($null -eq $folder) { return $label }
        if (-not [Reader]::IsMissing($revision)) { return $this.Reader.Fail($revisionPath, "originalUriBaseIds.${name}にuriがある時は書けません") }
        return [FolderState]::new($label, $folder)
    }

    [object] ReadBefore([object]$bases) {
        $path = 'runs[0].properties.reviewRun.baseRevision'
        $state = $this.ReadState($bases, 'BEFORE', $path, [Reader]::Field([SarifReader]::Props($this.Json), 'baseRevision'))
        if ($this.Reader.Failed() -or $state -is [FolderState]) { return $state }
        $properties = $this.Reader.Object([Reader]::Field($this.Json, 'properties'), 'runs[0].properties')
        $props = $this.Reader.Object([Reader]::Field($properties, 'reviewRun'), 'runs[0].properties.reviewRun')
        $revision = [Revision]::Read($this.Reader, [Reader]::Field($props, 'baseRevision'), $path)
        if ($this.Reader.Failed()) { return $null }
        return [RevisionState]::new($state, $revision)
    }

    [object] ReadAfter([object]$bases) {
        $path = 'runs[0].versionControlProvenance'
        $value = [Reader]::Field($this.Json, 'versionControlProvenance')
        $state = $this.ReadState($bases, 'AFTER', $path, $value)
        if ($this.Reader.Failed() -or $state -is [FolderState]) { return $state }
        $revision = [Revision]::Read($this.Reader, $this.Single($value, $path), "${path}[0]")
        if ($this.Reader.Failed()) { return $null }
        return [RevisionState]::new($state, $revision)
    }

    [object] ReadPairs() {
        $pairs = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $this.Entries.get_Count(); $at++) {
            $entry = $this.Entries[$at]
            $role = $entry.ChangeRole()
            if ($null -eq $entry.Snapshot -or $null -eq $role) { continue }
            $path = "runs[0].artifacts[$at].properties.reviewRun.previous"
            $old = $null
            if ($null -ne $entry.PreviousPath) {
                $old = $this.SnapshotAt($(if ($null -eq $entry.PreviousIndex) { [Reader]::Missing } else { $entry.PreviousIndex }), "$path.index")
                if ($this.Reader.Failed()) { return $null }
                $null = $this.CheckReference($entry.PreviousIndex, $entry.PreviousPath, 'BEFORE', $path)
                if ($this.Reader.Failed()) { return $null }
            }
            $pair = [Pair]::Of($entry.StatusOf($role), $old, $entry.Snapshot)
            if ($null -eq $pair) { return $this.Reader.Fail($path, "${role}ですが、変更前のファイルの情報がありません") }
            $pairs.Add($pair)
        }
        return $pairs.ToArray()
    }

    [object] ReadChanges() {
        $changes = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $this.Entries.get_Count(); $at++) {
            $entry = $this.Entries[$at]
            $path = "runs[0].artifacts[$at]"
            if (-not $entry.Has('analysisTarget')) { continue }
            if ([Text]::Same($entry.Side, 'before')) {
                if (-not $entry.Has('deleted')) { return $this.Reader.Fail("$path.roles", '変更前のファイルですが、deletedがありません') }
                $changes.Add([Pair]::Of('deleted', $entry.Path, $null))
                continue
            }
            $role = $entry.ChangeRole()
            if ($null -eq $role) { return $this.Reader.Fail("$path.roles", '変更の種類がありません') }
            $change = [Pair]::Of($entry.StatusOf($role), $entry.PreviousPath, $entry.Path)
            if ($null -eq $change) { return $this.Reader.Fail("$path.properties.reviewRun.previous", "${role}ですが、変更前のファイルの情報がありません") }
            $changes.Add($change)
        }
        return [Pair]::SortedChanges($changes.ToArray())
    }

    [object] ReadDiffSubject([object]$bases) {
        $pairs = $this.ReadPairs()
        $changes = if ($this.Reader.Failed()) { $null } else { $this.ReadChanges() }
        $old = if ($this.Reader.Failed()) { $null } else { $this.ReadBefore($bases) }
        $new = if ($this.Reader.Failed()) { $null } else { $this.ReadAfter($bases) }
        if ($this.Reader.Failed()) { return $null }
        return [DiffSubject]@{ Before = $old; After = $new; Changes = $changes; Pairs = $pairs }
    }

    [object] ReadPathsSubject() {
        $paths = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        $files = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        $targets = [Collections.Generic.List[object]]::new()
        foreach ($entry in $this.Entries) {
            if (-not $entry.Has('analysisTarget')) { continue }
            $null = $paths.Add($entry.Path)
            if (-not $entry.Has('directory')) { $null = $files.Add($entry.Path) }
        }
        foreach ($entry in $this.Entries) {
            if (-not $entry.Has('analysisTarget')) { continue }
            $isNested = $entry.Path.Length -gt 0 -and $paths.Contains('')
            for ($slash = $entry.Path.IndexOf([char]'/'); $slash -ge 0 -and -not $isNested; $slash = $entry.Path.IndexOf([char]'/', $slash + 1)) {
                $isNested = $paths.Contains($entry.Path.Substring(0, $slash))
            }
            if (-not $isNested) { $targets.Add([Target]@{ Path = $entry.Path; Directory = $entry.Has('directory') }) }
        }
        return [PathsSubject]@{ Targets = $targets.ToArray(); Files = [Text]::Sorted($files) }
    }

    [void] CheckFormat([object]$log) {
        $path = 'properties.reviewRun.formatVersion'
        $null = $this.Reader.OneOf([Reader]::Field($log, 'version'), @('2.1.0'), 'version')
        $properties = $this.Reader.Object([Reader]::Field($log, 'properties'), 'properties')
        $props = $this.Reader.Object([Reader]::Field($properties, 'reviewRun'), 'properties.reviewRun')
        $version = $this.Reader.Positive([Reader]::Field($props, 'formatVersion'), $path)
        $supported = [SarifReader]::FormatVersion
        if (-not $this.Reader.Failed() -and $version -ne $supported) {
            $null = $this.Reader.Fail($path, "このReviewdeskで対応していない形式のバージョンです($([Text]::Number($version)))。対応しているのは${supported}だけです")
        }
    }

    # 項目どうしの食い違いを、まとめて挙げる。
    static [object] Problems([Run]$run) {
        $problems = [Collections.Generic.List[string]]::new()
        if ($null -ne $run.InformationUri -and -not [Paths]::HttpUri.IsMatch($run.InformationUri)) {
            $problems.Add("$([SarifReader]::Driver).informationUri: httpかhttpsのURIではありません($($run.InformationUri))")
        }
        $ids = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        for ($at = 0; $at -lt $run.Rules.Length; $at++) {
            $rule = $run.Rules[$at]
            $path = "$([SarifReader]::Driver).rules[$at]"
            $isFile = [Paths]::IsSafeRelative($rule.Id) -or [Paths]::IsAbsolute($rule.Id)
            $isNew = $ids.Add($rule.Id)
            if ($rule.Id.Length -eq 0) {
                $problems.Add("$path.id: 観点のidが空です")
            } elseif (-not $isNew) {
                $problems.Add("$path.id: 前の観点と同じidです($($rule.Id))")
            } elseif ($null -ne $run.Criteria -and -not $isFile) {
                $problems.Add("$path.id: 観点ファイルを指す相対パスか絶対パスではありません($($rule.Id))")
            } elseif ($null -ne $rule.HelpUri -and -not [Paths]::HttpUri.IsMatch($rule.HelpUri)) {
                $problems.Add("$path.helpUri: httpかhttpsのURIではありません($($rule.HelpUri))")
            }
        }
        if ($null -ne $run.Criteria) {
            if ($run.Rules.Length -eq 0) { $problems.Add("$([SarifReader]::CriteriaPath): 観点の無い実行に、観点フォルダの情報があります") }
            for ($at = 0; $at -lt $run.Criteria.Unfinished.Length; $at++) {
                $id = $run.Criteria.Unfinished[$at]
                if (-not $ids.Contains($id)) { $problems.Add("$([SarifReader]::Notifications)[$at].associatedRule.id: tool.driver.rulesにありません($id)") }
            }
            if ($run.Successful -and $run.Criteria.Unfinished.Length -gt 0) { $problems.Add("$([SarifReader]::Invocation).executionSuccessful: 終えていない観点の通知があるのに、trueになっています。falseにしてください") }
        }
        for ($at = 0; $at -lt $run.Findings.Length; $at++) {
            $id = $run.Findings[$at].RuleId
            if ($null -ne $id -and -not $ids.Contains($id)) { $problems.Add("runs[0].results[$at].ruleId: tool.driver.rulesにありません($id)") }
        }
        $guids = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        for ($at = 0; $at -lt $run.Findings.Length; $at++) {
            if (-not $guids.Add($run.Findings[$at].Guid)) { $problems.Add("runs[0].results[$at].guid: 前の指摘と同じです") }
        }
        return $problems.ToArray()
    }

    [object] ReadRun([object]$log) {
        $this.CheckFormat($log)
        $this.Json = $this.Reader.Object($this.Single([Reader]::Field($log, 'runs'), 'runs'), 'runs[0]')
        $tool = $this.Reader.Object([Reader]::Field($this.Json, 'tool'), 'runs[0].tool')
        $driverJson = $this.Reader.Object([Reader]::Field($tool, 'driver'), [SarifReader]::Driver)
        $start = [SarifReader]::Invocation
        $source = $this.Reader.Object($this.Single([Reader]::Field($this.Json, 'invocations'), 'runs[0].invocations'), $start)
        $null = $this.Reader.OneOf([Reader]::Field($this.Json, 'columnKind'), @('utf16CodeUnits'), 'runs[0].columnKind')
        $bases = $this.Reader.OptionalObject([Reader]::Field($this.Json, 'originalUriBaseIds'), 'runs[0].originalUriBaseIds')
        $this.HasCriteria = -not [Reader]::IsMissing([Reader]::Field($bases, 'CRITERIA'))
        $this.IsDiff = -not [Reader]::IsMissing([Reader]::Field($bases, 'BEFORE'))
        $items = $this.Reader.Array([Reader]::Field($driverJson, 'rules'), "$([SarifReader]::Driver).rules")
        for ($at = 0; $at -lt $items.Length -and -not $this.Reader.Failed(); $at++) { $this.ReadRule($items[$at], "$([SarifReader]::Driver).rules[$at]") }
        $items = $this.Reader.Array([Reader]::Field($this.Json, 'artifacts'), 'runs[0].artifacts')
        for ($at = 0; $at -lt $items.Length -and -not $this.Reader.Failed(); $at++) { $this.ReadEntry($items[$at], "runs[0].artifacts[$at]") }
        if ($this.Reader.Failed()) { return $null }
        $run = $this.ReadHead($driverJson, $source, $bases)
        $items = $this.Reader.Array([Reader]::Field($this.Json, 'results'), 'runs[0].results')
        $found = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $items.Length -and -not $this.Reader.Failed(); $at++) { $found.Add($this.ReadFinding($items[$at], "runs[0].results[$at]")) }
        if ($this.Reader.Failed()) { return $null }
        $run.Findings = $found.ToArray()
        $run.Subject = if ($this.IsDiff) { $this.ReadDiffSubject($bases) } else { $this.ReadPathsSubject() }
        if ($this.Reader.Failed()) { return $null }
        $problems = [SarifReader]::Problems($run)
        if ($problems.Length -gt 0) { return $this.Reader.Stop($problems -join "`n") }
        return $run
    }

    # 指摘と対象のほかの、実行の情報を読む。
    [object] ReadHead([object]$driverJson, [object]$source, [object]$bases) {
        $unfinished = $this.ReadUnfinished($source)
        $id = $this.Reader.String([Reader]::Field($this.Reader.Object([Reader]::Field($this.Json, 'automationDetails'), 'runs[0].automationDetails'), 'guid'), 'runs[0].automationDetails.guid')
        if (-not $this.Reader.Failed() -and -not [Reply]::UuidV4.IsMatch($id)) { $null = $this.Reader.Fail('runs[0].automationDetails.guid', [Reply]::UuidV4Expected) }
        $version = $this.Reader.OptionalString([Reader]::Field($driverJson, 'version'), "$([SarifReader]::Driver).version")
        $uri = $this.Reader.OptionalString([Reader]::Field($driverJson, 'informationUri'), "$([SarifReader]::Driver).informationUri")
        $name = $this.Reader.NonEmpty([Reader]::Field($driverJson, 'name'), "$([SarifReader]::Driver).name")
        $path = [SarifReader]::Invocation
        $start = [Clock]::Read($this.Reader, [Reader]::Field($source, 'startTimeUtc'), "$path.startTimeUtc")
        $end = [Clock]::Read($this.Reader, [Reader]::Field($source, 'endTimeUtc'), "$path.endTimeUtc")
        if (-not $this.Reader.Failed() -and [Clock]::Millis($end) -lt [Clock]::Millis($start)) { $null = $this.Reader.Fail("$path.endTimeUtc", '開始時刻(startTimeUtc)より前です') }
        $successful = $this.Reader.Boolean([Reader]::Field($source, 'executionSuccessful'), "$path.executionSuccessful")
        $criteria = $null
        if ($this.HasCriteria) {
            $criteriaJson = $this.Reader.Object([Reader]::Field($bases, 'CRITERIA'), [SarifReader]::CriteriaPath)
            $folder = $this.ReadFolder([Reader]::Field($criteriaJson, 'uri'), "$([SarifReader]::CriteriaPath).uri")
            $criteria = [Criteria]@{ Folder = $folder; Documents = $this.Documents; Unfinished = $unfinished }
        }
        if ($this.Reader.Failed()) { return [Run]::new() }
        return [Run]@{
            Guid = $id; ToolName = $name; ToolVersion = $version; InformationUri = $uri
            StartTime = $start; EndTime = $end; Successful = $successful
            Rules = $this.Rules.ToArray(); Criteria = $criteria; Artifacts = $this.Artifacts.ToArray()
        }
    }
}

# スナップショットの行が、今のファイルのどこにあるかを、最短の編集の差分から求める。
class LineMatcher {
    # 比べる手間の上限。1歩は、調べた位置1つか、一致した行1つにあたる。Node.js版と同じ数え方にして、打ち切る差分を揃える。
    static [int]$MaxSteps = 1000000
    static [int]$StepsPerFrontier = 16
    [string[]]$Before
    [string[]]$After
    [int[]]$Kept

    LineMatcher([string[]]$before, [string[]]$after) {
        $this.Before = $before
        $this.After = $after
        $this.Kept = [int[]]::new($before.Length)
        for ($at = 0; $at -lt $before.Length; $at++) { $this.Kept[$at] = -1 }
        $shared = [math]::Min($before.Length, $after.Length)
        $prefix = 0
        while ($prefix -lt $shared -and [string]::Equals($before[$prefix], $after[$prefix])) {
            $this.Kept[$prefix] = $prefix
            $prefix++
        }
        if ($prefix -lt $shared) { $this.MatchFrom($prefix) }
    }

    # 両方にある行だけを番号にして比べる。
    [void] MatchFrom([int]$prefix) {
        $numbers = [Collections.Generic.Dictionary[string, int]]::new([StringComparer]::Ordinal)
        for ($at = $prefix; $at -lt $this.Before.Length; $at++) {
            if (-not $numbers.ContainsKey($this.Before[$at])) { $numbers[$this.Before[$at]] = $numbers.get_Count() }
        }
        $afterAt = [Collections.Generic.List[int]]::new()
        $right = [Collections.Generic.List[int]]::new()
        $common = [Collections.Generic.HashSet[int]]::new()
        for ($at = $prefix; $at -lt $this.After.Length; $at++) {
            if (-not $numbers.ContainsKey($this.After[$at])) { continue }
            $number = $numbers[$this.After[$at]]
            $afterAt.Add($at)
            $right.Add($number)
            $null = $common.Add($number)
        }
        $beforeAt = [Collections.Generic.List[int]]::new()
        $left = [Collections.Generic.List[int]]::new()
        for ($at = $prefix; $at -lt $this.Before.Length; $at++) {
            $number = $numbers[$this.Before[$at]]
            if (-not $common.Contains($number)) { continue }
            $beforeAt.Add($at)
            $left.Add($number)
        }
        if ($left.get_Count() -gt 0) { $this.Search($left.ToArray(), $right.ToArray(), $beforeAt.ToArray(), $afterAt.ToArray()) }
    }

    # 編集を1つ足した時に、前の行のどこから比べ始めるかを返す。$previousは、削除の数が$fewestから順に、着いた位置を並べた物。
    static [int] StartAfter([int[]]$previous, [int]$fewest, [int]$deletions) {
        $at = $deletions - $fewest
        $deleted = if ($at -gt 0 -and $at -le $previous.Length) { $previous[$at - 1] + 1 } else { 0 }
        $added = if ($at -ge 0 -and $at -lt $previous.Length) { $previous[$at] } else { -1 }
        return [math]::Max($deleted, $added)
    }

    # 両方の終わりに着くまで、編集の数を1つずつ増やして探す。手間が上限を超えたら、残りの行を対応付けない。
    [void] Search([int[]]$left, [int[]]$right, [int[]]$beforeAt, [int[]]$afterAt) {
        $leftLength = $left.Length
        $rightLength = $right.Length
        $limit = [LineMatcher]::MaxSteps
        $frontiers = [Collections.Generic.List[int[]]]::new()
        $previous = [int[]]::new(0)
        $previousFewest = 0
        $steps = 0
        for ($edits = 0; ; $edits++) {
            $fewest = [math]::Max(0, $edits - $rightLength)
            $most = [math]::Min($edits, $leftLength)
            $reached = [int[]]::new($most - $fewest + 1)
            $previousLength = $previous.Length
            $steps += [LineMatcher]::StepsPerFrontier
            for ($deletions = $fewest; $deletions -le $most; $deletions++) {
                if ($steps -gt $limit) { return }
                $shift = $edits - 2 * $deletions
                $index = $deletions - $previousFewest
                $start = 0
                if ($index -gt 0 -and $index -le $previousLength) { $start = $previous[$index - 1] + 1 }
                if ($index -lt $previousLength -and $previous[$index] -gt $start) { $start = $previous[$index] }
                $x = $start
                $y = $x + $shift
                while ($x -lt $leftLength -and $y -lt $rightLength -and $left[$x] -eq $right[$y]) { $x++; $y++ }
                if ($x -ge $leftLength -and $y -ge $rightLength) {
                    $this.Trace($frontiers, $leftLength, $rightLength, $beforeAt, $afterAt)
                    return
                }
                $reached[$deletions - $fewest] = $x
                $steps += $x - $start + 1
            }
            $frontiers.Add($reached)
            $previous = $reached
            $previousFewest = $fewest
        }
    }

    [void] Trace([Collections.Generic.List[int[]]]$frontiers, [int]$leftLength, [int]$rightLength, [int[]]$beforeAt, [int[]]$afterAt) {
        $x = $leftLength
        $deletions = [int](($frontiers.get_Count() + $leftLength - $rightLength) / 2)
        for ($edits = $frontiers.get_Count(); $edits -ge 0; $edits--) {
            $shift = $edits - 2 * $deletions
            $previous = if ($edits -gt 0) { $frontiers[$edits - 1] } else { [int[]]::new(0) }
            $fewest = [math]::Max(0, $edits - 1 - $rightLength)
            $start = [LineMatcher]::StartAfter($previous, $fewest, $deletions)
            while ($x -gt $start) {
                $x--
                $this.Kept[$beforeAt[$x]] = $afterAt[$x + $shift]
            }
            $index = $deletions - $fewest
            if ($edits -gt 0 -and ($index -lt 0 -or $index -ge $previous.Length -or $previous[$index] -lt $start)) {
                $deletions--
                $x = $start - 1
            }
        }
    }

    # 範囲の行が、続いたまま残っていれば、今のファイルでの範囲を返す。
    [object] Find([Span]$span) {
        $start = $this.Kept[$span.Start - 1]
        if ($start -lt 0) { return $null }
        for ($line = $span.Start + 1; $line -le $span.End; $line++) {
            if ($this.Kept[$line - 1] -ne $start + $line - $span.Start) { return $null }
        }
        return [Span]::new([long]$start + 1, [long]$start + 1 + $span.End - $span.Start)
    }
}

# 指摘の一覧の出力を作る。
class FindingViews {
    [Run]$Run
    [object]$Currents
    [object]$Matchers = [Json]::Object()
    FindingViews([Run]$run, [object]$currents) { $this.Run = $run; $this.Currents = $currents }

    # 今のワークスペースのファイルのパスを返す。変更後がリビジョンの差分では$nullを返す。
    static [object] WorkspaceFile([Run]$run, [string]$path) {
        if ($run.Subject -is [PathsSubject]) { return $path }
        if ($run.Subject.After -is [FolderState]) { return [Paths]::Normalize([Paths]::Join($run.Subject.After.Folder, $path)) }
        return $null
    }

    static [bool] SameLines([string[]]$left, [int]$from, [string[]]$right) {
        if ($from + $right.Length -gt $left.Length) { return $false }
        for ($at = 0; $at -lt $right.Length; $at++) {
            if (-not [string]::Equals($left[$from + $at], $right[$at])) { return $false }
        }
        return $true
    }

    # 修正案の行が、指摘の行の周りにもうあれば、直した後とみなす。
    static [bool] IsFixed([Snapshot]$old, [Snapshot]$now, [Span]$span, [Span]$anchor, [string[]]$lines) {
        $length = $span.End - $span.Start + 1
        if ($lines.Length -eq $length -and [FindingViews]::SameLines($old.Lines, $span.Start - 1, $lines)) { return $false }
        for ($first = [math]::Max(1, $anchor.End - $lines.Length + 1); $first -le $anchor.Start; $first++) {
            if ([FindingViews]::SameLines($now.Lines, $first - 1, $lines)) { return $true }
        }
        return $false
    }

    [object] Anchor([Finding]$finding, [string]$contents, [string]$file) {
        $current = $this.Currents[$file]
        if ($null -eq $current) { return [Json]::Defined(@('kind', 'deleted')) }
        $span = [Span]::Of($finding.Region)
        $old = [Snapshot]::Of($contents)
        $now = [Snapshot]::Of($current)
        $key = [string]$finding.Artifact
        if ([Text]::Same($contents, $current)) {
            $anchor = $span
        } else {
            if (-not $this.Matchers.Contains($key)) { $this.Matchers.Add($key, [LineMatcher]::new($old.Lines, $now.Lines)) }
            $anchor = $this.Matchers[$key].Find($span)
        }
        if ($null -eq $anchor) { return [Json]::Defined(@('kind', 'outdated')) }
        if ($null -ne $finding.Fix -and [FindingViews]::IsFixed($old, $now, $span, $anchor, $finding.Fix.Lines)) { return [Json]::Defined(@('kind', 'outdated')) }
        return [Json]::Defined(@('kind', 'current', 'startLine', $anchor.Start, 'endLine', $anchor.End))
    }

    [object] View([Finding]$finding) {
        $artifact = $this.Run.Artifacts[$finding.Artifact]
        $file = [FindingViews]::WorkspaceFile($this.Run, $artifact.Path)
        $span = [Span]::Of($finding.Region)
        $replies = [Collections.Generic.List[object]]::new()
        foreach ($reply in $finding.Replies) { $replies.Add($reply.ToJson()) }
        $fix = if ($null -ne $finding.Fix) { [Json]::Defined(@('description', $finding.Fix.Description, 'lines', $finding.Fix.Lines)) }
        return [Json]::Defined(@(
                'guid', $finding.Guid,
                'file', $artifact.Path,
                'workspaceFile', $file,
                'startLine', $span.Start,
                'endLine', $span.End,
                'criterion', $finding.RuleId,
                'level', $finding.Level,
                'message', $finding.Message,
                'state', [Reply]::StateOf($finding.Replies),
                'reason', [Reply]::NotPlannedReason($finding.Replies),
                'requiresAction', $finding.RequiresAction(),
                'fix', $fix,
                'replies', $replies.ToArray(),
                'anchor', $(if ($null -ne $file) { $this.Anchor($finding, $artifact.Contents, $file) })
            ))
    }
}

# ファイル。パスは、ワークスペースからの相対パスか絶対パスで受け取る。
class Store {
    static [bool]$IsWindows = [IO.Path]::DirectorySeparatorChar -eq '\'
    static [regex]$Root = [regex]::new($(if ([IO.Path]::DirectorySeparatorChar -eq '\') { '\A(?://[^/]+/[^/]+(?:/|\z)|(?:[A-Za-z]:)?/)' } else { '\A/' }))
    static [string[]]$SkippedFolders = @('.git', '.svn', '.hg', 'node_modules')
    [Reader]$Reader
    [string]$CurrentRoot
    [string[]]$CurrentNames
    [Collections.Generic.Dictionary[string, string]]$RealPaths = [Collections.Generic.Dictionary[string, string]]::new([StringComparer]::Ordinal)

    Store([Reader]$reader, [string]$cwd) {
        $this.Reader = $reader
        $current = [Store]::Slashed($cwd) + '/'
        $this.CurrentRoot = [Store]::Root.Match($current).Value
        $this.CurrentNames = [Store]::Names([string[]]@(), $current.Substring($this.CurrentRoot.Length))
    }

    static [string] Slashed([string]$path) { if ([Store]::IsWindows) { return $path.Replace('\', '/') } else { return $path } }

    static [bool] SameName([string]$left, [string]$right) {
        return [string]::Equals($left, $right, $(if ([Store]::IsWindows) { [StringComparison]::OrdinalIgnoreCase } else { [StringComparison]::Ordinal }))
    }

    static [string[]] Names([string[]]$base, [string]$rest) {
        $names = [Collections.Generic.List[string]]::new($base)
        foreach ($segment in $rest.Split('/')) {
            if ([Text]::Same($segment, '..')) {
                if ($names.get_Count() -gt 0) { $names.RemoveAt($names.get_Count() - 1) }
            } elseif (-not [Text]::IsOneOf($segment, @('', '.'))) {
                $names.Add($segment)
            }
        }
        return $names.ToArray()
    }

    # 根と、その下の名前の並びを返す。ファイルシステムは見ない。
    [object] Resolve([string]$path) {
        $text = [Store]::Slashed($path)
        if ([Store]::IsWindows -and [regex]::IsMatch($text, '\A[A-Za-z]:(?!/)')) {
            $isCurrent = [Store]::SameName($this.CurrentRoot, $text.Substring(0, 2) + '/')
            $text = if ($isCurrent) { $text.Substring(2) } else { $text.Substring(0, 2) + '/' + $text.Substring(2) }
        }
        $found = [Store]::Root.Match($text)
        if (-not $found.Success) { return @($this.CurrentRoot, [Store]::Names($this.CurrentNames, $text)) }
        $start = if ([Text]::Same($found.Value, '/')) { $this.CurrentRoot } else { $found.Value.TrimEnd('/') + '/' }
        return @($start, [Store]::Names([string[]]@(), $text.Substring($found.Length)))
    }

    [string] Absolute([string]$path) {
        $start, $names = $this.Resolve($path)
        return $start + ($names -join '/')
    }

    [string] WorkspacePath([string]$path) {
        $start, $names = $this.Resolve($path)
        $base = $this.CurrentNames
        if (-not [Store]::SameName($start, $this.CurrentRoot)) { return [Paths]::Normalize($start + ($names -join '/')) }
        $shared = 0
        while ($shared -lt $base.Length -and $shared -lt $names.Length -and [Store]::SameName($base[$shared], $names[$shared])) { $shared++ }
        $segments = [Collections.Generic.List[string]]::new()
        for ($at = $shared; $at -lt $base.Length; $at++) { $segments.Add('..') }
        for ($at = $shared; $at -lt $names.Length; $at++) { $segments.Add($names[$at]) }
        return [Paths]::Normalize($segments -join '/')
    }

    [string] InputPath([string]$path) {
        $inside = $this.WorkspacePath($path)
        if (-not [Text]::Same($inside.Split('/')[0], '..') -and -not [Paths]::IsAbsolute($inside)) { return $inside }
        return [Paths]::Normalize($this.Absolute($path))
    }

    # リンクの先を、リンクのあるフォルダからの相対パスか絶対パスで返す。リンクでなければ$nullを返す。
    static [object] LinkTarget([string]$full) {
        try {
            $attributes = [IO.File]::GetAttributes($full)
        } catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] {
            # Windowsのほかでは、Node.jsと同じく、途中がファイルのパスを、無いパスと区別して誤りにする。
            if (-not [Store]::IsWindows -and [IO.File]::Exists([IO.Path]::GetDirectoryName($full))) { throw [IO.IOException]::new('途中がフォルダではないパスです') }
            return $null
        }
        if (-not ($attributes -band [IO.FileAttributes]::ReparsePoint)) { return $null }
        $item = Get-Item -LiteralPath $full -Force -ErrorAction Stop
        if (-not [Text]::IsOneOf($item.LinkType, @('SymbolicLink', 'Junction'))) { return $null }
        # PowerShell 5.1は、共有フォルダとボリュームを指すリンクの先を、先頭の\\を落として返す。
        return [regex]::Replace(@($item.Target)[0], '\A(?=UNC\\|Volume\{)(?:UNC\\)?', '\\')
    }

    # リンクを全てたどった後の絶対パス。まだ無い部分は、書いてある名前のまま残す。
    [string] RealPath([string]$full, [int]$hops) {
        if ($this.RealPaths.ContainsKey($full)) { return $this.RealPaths[$full] }
        $start = [Store]::Root.Match($full).Value
        if ($full.Length -le $start.Length) { return $full }
        if ($hops -gt 40) { throw [IO.IOException]::new('リンクが循環しています') }
        $slash = $full.LastIndexOf([char]'/')
        $folder = $this.RealPath($full.Substring(0, [math]::Max($start.Length, $slash)), $hops)
        $real = $folder.TrimEnd('/') + $full.Substring($slash)
        $target = [Store]::LinkTarget($real)
        if ($null -ne $target) { $real = $this.RealPath([Store]::new($this.Reader, $folder).Absolute($target), $hops + 1) }
        $this.RealPaths[$full] = $real
        return $real
    }

    # 8.3形式の短い名前は、元の名前と比べられるように展開する。
    # .NET Frameworkは、まだ無いパスの途中の短い名前を残すことがあるので、存在する一番近い親までを展開する。
    # 末尾の空白と点は展開で落ちるので、それらで終わる名前は無い物として扱い、書いたとおりに残す。
    [string] ComparablePath([string]$path) {
        $real = $this.RealPath($this.Absolute($path), 0)
        if (-not [Store]::IsWindows -or $real.IndexOf([char]'~') -lt 0) { return $real }
        $start = [Store]::Root.Match($real).Length
        $end = $real.Length
        while ($end -gt $start) {
            $parent = $real.Substring(0, $end)
            if ([Store]::IsExactName($parent) -and ([IO.Directory]::Exists($parent) -or [IO.File]::Exists($parent))) { break }
            $end = [math]::Max($start, $real.LastIndexOf([char]'/', $end - 1))
        }
        $found = [Store]::Slashed([IO.Path]::GetFullPath($real.Substring(0, $end)))
        if ($end -eq $real.Length) { return $found }
        return $found.TrimEnd('/') + '/' + $real.Substring($end).TrimStart('/')
    }

    # リンクをたどった先の、ワークスペースからの相対パス。外なら$nullを返す。まだ無いパスは、存在する一番近い親の先で決まる。
    [object] RealPathInside([string]$path) {
        $folder = $this.ComparablePath('').TrimEnd('/') + '/'
        $real = $this.ComparablePath($path).TrimEnd('/') + '/'
        if ($real.Length -lt $folder.Length -or -not [Store]::SameName($real.Substring(0, $folder.Length), $folder)) { return $null }
        return $real.Substring($folder.Length).TrimEnd('/')
    }

    # 渡されたパスを、ワークスペースの中なら相対パスにする。書かれたパスで中でなければ、リンクと短い名前をたどった実際の場所で見る。
    # 外か、実際の場所を調べられなければ、isInputなら絶対パスで、違えばワークスペースからのパスで返す。
    [string] Locate([string]$path, [bool]$isInput) {
        $inside = $this.WorkspacePath($path)
        if ([Paths]::IsWorkspace($inside)) { return $inside }
        try {
            $real = $this.RealPathInside($path)
        } catch {
            $real = $null
        }
        if ($null -ne $real) { return [Paths]::Normalize($this.OnDisk($real)) }
        if ($isInput) { return $this.InputPath($path) } else { return $inside }
    }

    # リンク、短い名前、大文字と小文字の違いをなくした、ワークスペースからの相対パス。
    [object] RealWorkspacePath([string]$path) {
        if (-not $this.Allows($path, $false)) { return $null }
        return [Paths]::Normalize($this.OnDisk($this.RealPathInside($path)))
    }

    # ワークスペースからの相対パスの大文字と小文字を、ディスク上の名前に合わせる。
    [string] OnDisk([string]$inside) {
        if (-not [Store]::IsWindows) { return $inside }
        $folder = $this.ComparablePath('').TrimEnd('/')
        $names = [Collections.Generic.List[string]]::new()
        foreach ($segment in $inside.Split('/')) {
            $names.Add([Store]::NameOnDisk("$folder/", $segment))
            $folder = "$folder/$segment"
        }
        return $names -join '/'
    }

    # 無いファイルと、一覧できないフォルダの中の名前は、書いてあるとおりに返す。
    static [string] NameOnDisk([string]$folder, [string]$name) {
        try {
            foreach ($entry in [IO.DirectoryInfo]::new($folder).GetFileSystemInfos($name)) {
                if ([Store]::SameName($entry.Name, $name)) { return $entry.Name }
            }
        } catch {
            return $name
        }
        return $name
    }

    [object] Refusal([string]$path, [bool]$anywhere) {
        if (-not [Paths]::IsWorkspace($path) -and -not ($anywhere -and [Paths]::IsAbsolute($path))) { return 'ワークスペース内を指す相対パスではありません' }
        try {
            if ($anywhere -or $null -ne $this.RealPathInside($path)) { return $null }
        } catch {
            return [Store]::Detail($_)
        }
        return 'ワークスペースの外を指すリンクを通るパスです'
    }

    # パスを読み書きしてよいか。anywhereは、ワークスペースの外にあってもよい入力を読む時だけ真にする。
    [bool] Allows([string]$path, [bool]$anywhere) {
        if ($this.Reader.Failed()) { return $false }
        $refused = $this.Refusal($path, $anywhere)
        if ($null -eq $refused) { return $true }
        $null = $this.Reader.Stop([AccessFailed]::new($path, $refused))
        return $false
    }

    static [string] Detail([object]$problem) {
        $exception = $problem.Exception.GetBaseException()
        return "$($exception.GetType().Name): $($exception.Message)"
    }

    # .NETは末尾の空白と点を落とした名前のファイルを開く。Node.jsと同じく、書いたとおりの名前のファイルだけを探す。
    static [bool] IsExactName([string]$path) {
        return -not [Store]::IsWindows -or -not [regex]::IsMatch($path, '[ .](?:/|\z)')
    }

    # .NETのExistsは、リンクの先が無くても、リンクがあれば真を返す。リンクなら、たどった先に同じ種類の物があるかを見る。
    # 途中がファイルのパスと、権限が無くて調べられないパスにも偽を返す。Windowsのほかでは、Node.jsと同じく、無いパスと区別して誤りにする。
    [bool] Exists([string]$path, [bool]$anywhere) {
        if (-not $this.Allows($path, $anywhere) -or -not [Store]::IsExactName($path)) { return $false }
        $full = $this.Absolute($path)
        $isDirectory = [IO.Directory]::Exists($full)
        $isFound = $isDirectory -or [IO.File]::Exists($full)
        if (-not $isFound -and [Store]::IsWindows) { return $false }
        try {
            if ($isFound -and $null -eq [Store]::LinkTarget($full)) { return $true }
            $real = $this.RealPath($full, 0)
        } catch {
            $null = $this.Reader.Stop([AccessFailed]::new($path, [Store]::Detail($_)))
            return $false
        }
        if ($isDirectory) { return [IO.Directory]::Exists($real) } else { return $isFound -and [IO.File]::Exists($real) }
    }

    [object] ReadBytes([string]$path, [bool]$anywhere) {
        if (-not $this.Allows($path, $anywhere)) { return $null }
        try {
            return [IO.File]::ReadAllBytes($this.Absolute($path))
        } catch {
            return $this.Reader.Stop([AccessFailed]::new($path, [Store]::Detail($_)))
        }
    }

    # フォルダの中の名前から種類への対応を返す。シンボリックリンクなどはotherにして、先をたどらない。
    [object] List([string]$path) {
        $entries = [Json]::Object()
        if (-not $this.Exists($path, $false)) { return $entries }
        try {
            foreach ($entry in [IO.DirectoryInfo]::new($this.Absolute($path)).GetFileSystemInfos()) {
                $kind = if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { 'other' } elseif ($entry -is [IO.DirectoryInfo]) { 'directory' } else { 'file' }
                $entries.Add($entry.Name, $kind)
            }
        } catch {
            $null = $this.Reader.Stop([AccessFailed]::new($path, [Store]::Detail($_)))
        }
        return $entries
    }

    # 一時ファイルに書いてから名前を変え、読む側から書きかけのファイルが見えないようにする。
    [void] Replace([string]$path, [string]$text) {
        if (-not $this.Allows($path, $false)) { return }
        $full = $this.Absolute($path)
        $temporary = "$full.$([Text]::Random(6)).tmp"
        try {
            $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($full))
            [IO.File]::WriteAllBytes($temporary, [Text]::Utf8.GetBytes($text))
            for ($attempt = 1; $true; $attempt++) {
                try {
                    if ([IO.File]::Exists($full)) { [IO.File]::Replace($temporary, $full, [NullString]::Value) } else { [IO.File]::Move($temporary, $full) }
                    break
                } catch {
                    if ($attempt -ge 20) { throw }
                    [Threading.Thread]::Sleep(10 * $attempt)
                }
            }
        } catch {
            $null = $this.Reader.Stop([AccessFailed]::new($path, [Store]::Detail($_)))
            if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
        }
    }
}

# 同じ結果ファイルへの返信を、プロセスをまたいで1つずつ行うための排他。
# OSの排他なので、持ち主のプロセスが強制終了しても外れる。Node.jsとPythonの実装と同じファイルを使う。
class ResultLock {
    static [int]$LockWaitMs = 30000
    static [int]$RetryMs = 20
    static [int]$DeniedAttempts = 20
    static [string]$TimedOut = '他のプロセスの返信が終わるのを待ちましたが、順番が来ませんでした。少し待ってから、もう一度実行してください'
    static [int]$SharingViolation = 0x80070020
    # 他のプロセスがflockを取っている時のerrno。.NETは、LinuxとmacOSの誤りのHResultにerrnoを入れる。
    static [int[]]$WouldBlock = @(11, 35)
    [string]$Path
    [IO.FileStream]$Stream

    # 順番が来なければ、store.Readerを失敗にして$nullを返す。
    static [object] Take([Store]$store, [string]$file) {
        if (-not $store.Allows($file, $false)) { return $null }
        $lock = [ResultLock]@{ Path = "$($store.Absolute($file)).reviewdesk-lock" }
        try {
            if ($lock.Wait()) { return $lock }
        } catch {
            return $store.Reader.Stop([AccessFailed]::new($file, [Store]::Detail($_)))
        }
        return $store.Reader.Stop([AccessFailed]::new($file, [ResultLock]::TimedOut))
    }

    # Windowsは、他のプロセスが閉じている途中のファイルに、権限が無いという誤りを返す。
    [bool] Wait() {
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $denials = 0
        while ($true) {
            try {
                if ($this.TryOpen()) { return $true }
                $denials = 0
            } catch [UnauthorizedAccessException] {
                $denials++
                if ($denials -ge [ResultLock]::DeniedAttempts) { throw }
            } catch [IO.IOException] {
                if (-not $this.IsHeld($_.Exception.GetBaseException())) { throw }
                $denials = 0
            }
            if ($clock.ElapsedMilliseconds -ge [ResultLock]::LockWaitMs) { return $false }
            [Threading.Thread]::Sleep([ResultLock]::RetryMs)
        }
        return $false
    }

    # Windowsのほかでは、前の持ち主がファイルを消す瞬間と重なると、フォルダがあっても、ファイルが無いという誤りになることがある。
    [bool] IsHeld([Exception]$problem) {
        if ([Store]::IsWindows) { return $problem.HResult -eq [ResultLock]::SharingViolation }
        if ($problem -is [IO.FileNotFoundException]) { return [IO.Directory]::Exists([IO.Path]::GetDirectoryName($this.Path)) }
        return [ResultLock]::WouldBlock -contains $problem.HResult
    }

    # 他のプロセスが開けないように開く。Windowsでは閉じると消える。ほかのOSの.NETはflockを取る。
    # ただし、ファイルシステムがflockに対応しないか、DOTNET_SYSTEM_IO_DISABLEFILELOCKINGが設定してあると、.NETは誤りを返さず、排他の無いまま開く。
    [bool] TryOpen() {
        $options = if ([Store]::IsWindows) { [IO.FileOptions]::DeleteOnClose } else { [IO.FileOptions]::None }
        $this.Stream = [IO.FileStream]::new($this.Path, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 1, $options)
        if ([Store]::IsWindows -or $this.IsCurrent()) { return $true }
        $this.Stream.Dispose()
        return $false
    }

    # 取る前に、前の持ち主がファイルを消していないか。自分のプロセスの番号を長さにして、パスから見えるファイルと比べる。
    [bool] IsCurrent() {
        $this.Stream.SetLength([Diagnostics.Process]::GetCurrentProcess().Id)
        $found = [IO.FileInfo]::new($this.Path)
        return $found.Exists -and $found.Length -eq $this.Stream.Length
    }

    [void] Release() {
        try {
            if (-not [Store]::IsWindows) { [IO.File]::Delete($this.Path) }
        } finally {
            $this.Stream.Dispose()
        }
    }
}

# ファイルの中身の文。読めなければTextが$nullで、Kindに理由の種類が入る。
class FileText {
    [string]$Kind
    [string]$Detail
    [object]$Text

    static [FileText] Read([Store]$store, [string]$path, [bool]$anywhere) {
        $reader = [Reader]::new()
        $outer = $store.Reader
        $store.Reader = $reader
        $isFound = $store.Exists($path, $anywhere)
        $bytes = if ($isFound) { , $store.ReadBytes($path, $anywhere) }
        $store.Reader = $outer
        if ($reader.Failed()) { return [FileText]@{ Kind = 'unreadable'; Detail = $reader.Failure.Detail } }
        if (-not $isFound) { return [FileText]@{ Kind = 'missing' } }
        if ([Array]::IndexOf($bytes, [byte]0) -ge 0) { return [FileText]@{ Kind = 'binary' } }
        $decoded = [Text]::Decode($bytes)
        if ($null -eq $decoded) { return [FileText]@{ Kind = 'undecodable'; Detail = [Text]::NotUtf8 } }
        return [FileText]@{ Kind = 'text'; Text = $decoded }
    }

    # 引数で渡されたファイルを読む。読めなければ、誤りを足して$nullを返す。
    static [object] ReadInput([Store]$store, [Collections.Generic.List[object]]$errors, [string]$path, [string]$label) {
        $file = [FileText]::Read($store, $path, $true)
        if ($null -ne $file.Text -or $store.Reader.Failed()) { return $file.Text }
        $problems = @{
            missing = "${label}がありません"
            binary = "${label}がバイナリです"
            undecodable = $file.Detail
            unreadable = "${label}を読み込めません($($file.Detail))"
        }
        $errors.Add("${path}: $($problems[$file.Kind])")
        return $null
    }

    [string] SnapshotProblem([Need]$need) {
        $where = if ($null -eq $need.Side) { 'ワークスペース' } else { [ReviewInput]::StateNames[$need.Side] }
        $where = "${where}の$($need.Path)"
        $problems = @{
            missing = "${where}がありません($($need.File))"
            binary = "${where}はバイナリなので、スナップショットを取れません"
            undecodable = "${where}に$($this.Detail)"
            unreadable = "${where}をファイルとして読み込めません($($need.File)): $($this.Detail)"
        }
        return $problems[$this.Kind]
    }
}

class DiffInput {
    [string]$DiffFile
    [string]$ChangesFile
    [object]$BeforeFolder
    [object]$AfterFolder
}

class ResolvedDiff {
    [DiffSpec]$Spec
    [object]$Folders
    [string]$ChangesFile
    [object]$Changed
}

class LoadedCriterion {
    [Rule]$Rule
    [string]$Markdown
    [bool]$Completed
}

# レビューの対象と指摘ファイルを読んで確かめる。
class ReviewInput {
    static [hashtable]$StateNames = @{ before = '変更前の状態'; after = '変更後の状態' }
    [Store]$Store
    [Reader]$Reader
    [Collections.Generic.List[object]]$Errors = [Collections.Generic.List[object]]::new()
    [object[]]$Targets = @()
    [object]$Diff = $null
    [object[]]$Drafts = @()
    [object]$Criteria = $null
    [Plan]$Plan
    [object[]]$Artifacts = @()

    ReviewInput([Store]$store) { $this.Store = $store; $this.Reader = $store.Reader }

    # 誤りがあれば、まとめて失敗にする。
    [bool] Stopped() {
        if (-not $this.Reader.Failed() -and $this.Errors.get_Count() -gt 0) { $null = $this.Reader.Stop([Failures]::new($this.Errors.ToArray())) }
        return $this.Reader.Failed()
    }

    [void] LoadTargets([string[]]$given) {
        $kinds = [Json]::Object()
        $outside = [Collections.Generic.List[string]]::new()
        foreach ($text in $given) {
            $path = [Paths]::Normalize($text)
            if ($kinds.Contains($path)) { continue }
            $kinds.Add($path, $null)
            if (-not [Paths]::IsWorkspace($path)) { $outside.Add($path) }
        }
        if ($outside.get_Count() -gt 0) { $null = $this.Reader.Stop("ワークスペース内の相対パスで指定してください: $($outside -join ', ')"); return }
        $paths = [string[]]$kinds.get_Keys()
        $notFound = [Collections.Generic.List[string]]::new()
        foreach ($path in $paths) {
            $kinds[$path] = $this.KindOf($path)
            if ($null -eq $kinds[$path]) { $notFound.Add($path) }
        }
        if ($this.Reader.Failed()) { return }
        if ($notFound.get_Count() -gt 0) { $null = $this.Reader.Stop("見つかりません: $($notFound -join ', ')"); return }
        $found = [Collections.Generic.List[object]]::new()
        foreach ($path in [Text]::Sorted($paths)) {
            $isNested = $false
            foreach ($other in $paths) { if (-not [Text]::Same($other, $path) -and [Paths]::IsWithin($path, $other)) { $isNested = $true } }
            if (-not $isNested) { $found.Add([Target]@{ Path = $path; Directory = [Text]::Same($kinds[$path], 'directory') }) }
        }
        $this.Targets = $found.ToArray()
    }

    [object] KindOf([string]$path) {
        if ($path.Length -eq 0) { return 'directory' }
        $slash = $path.LastIndexOf([char]'/')
        $kind = $this.Store.List($path.Substring(0, [math]::Max(0, $slash)))[$path.Substring($slash + 1)]
        if (-not [Text]::Same($kind, 'other')) { return $kind }
        if (-not $this.Store.Exists($path, $false)) { return $null }
        if ([IO.Directory]::Exists($this.Store.Absolute($path))) { return 'directory' } else { return 'file' }
    }

    [object] SideFolder([DiffState]$state, [object]$extracted, [string]$side) {
        if ($state -is [FolderState]) {
            if ($null -ne $extracted) { $this.Errors.Add("--$side-dir: ${side}にfolderを指定した時は使えません") }
            return $state.Folder
        }
        if ($null -eq $extracted) { $this.Errors.Add("--$side-dir: ${side}にリビジョンを指定した時は、そのリビジョンを取り出したフォルダを指定してください") }
        return $extracted
    }

    [void] LoadDiff([DiffInput]$given) {
        $before = $this.Errors.get_Count()
        $spec = $null
        $text = [FileText]::ReadInput($this.Store, $this.Errors, $given.ChangesFile, '変更の一覧')
        if ($null -ne $text) { $spec = [DiffSpec]::Parse($this.Errors, $text, $given.ChangesFile) }
        $text = [FileText]::ReadInput($this.Store, $this.Errors, $given.DiffFile, '差分')
        if ($null -eq $text) { return }
        $patch = [Patch]::new($text)
        foreach ($problem in $patch.Errors) { $this.Errors.Add("$($given.DiffFile): $problem") }
        if ($this.Errors.get_Count() -gt $before) { return }
        $folders = @{
            before = $this.SideFolder($spec.Before, $given.BeforeFolder, 'before')
            after = $this.SideFolder($spec.After, $given.AfterFolder, 'after')
        }
        if ($this.Errors.get_Count() -gt $before) { return }
        $listed = $this.ListedFiles($spec.Changes, $patch.Pairs, $given)
        $this.CheckExists($spec, $folders, $given.ChangesFile)
        if ($this.Errors.get_Count() -eq $before -and -not $this.Reader.Failed()) { $this.CheckLines($spec, $folders, $listed, $given.DiffFile) }
        $this.Diff = [ResolvedDiff]@{ Spec = $spec; Folders = $folders; ChangesFile = $given.ChangesFile; Changed = $patch.Changed }
    }

    # リビジョンから取り出したフォルダはどこにあってもよく、フォルダの状態はワークスペースの中に限る。
    static [bool] IsAnywhere([DiffSpec]$spec, [string]$side) { return $spec.$side -isnot [FolderState] }

    # 差分に出た物を、変更の一覧の物と組にする。一覧に無いか変更の種類が違えば、誤りを足す。SVNは、追加と削除も両側に同じパスを書き、名前の変更では元のファイルの削除も書く。
    [object[]] ListedFiles([object[]]$changes, [object]$pairs, [DiffInput]$given) {
        $byAfter = [Json]::Object()
        $byPair = [Json]::Object()
        $byGone = [Json]::Object()
        foreach ($change in $changes) {
            if ($null -ne $change.After) { $byAfter[$change.After] = $change }
            $byPair[[PatchPair]::KeyOf($change.Before, $change.After)] = $change
            if ([Text]::IsOneOf($change.Status, @('deleted', 'renamed'))) { $byGone[$change.Before] = $change }
        }
        $listed = [Collections.Generic.List[object]]::new()
        $unlisted = [Json]::Object()
        foreach ($pair in $pairs) {
            $change = $byPair[[PatchPair]::KeyOf($pair.Before, $pair.After)]
            if ([Text]::Same($pair.Before, $pair.After)) {
                $change = if ($byAfter.Contains($pair.After)) { $byAfter[$pair.After] } else { $byGone[$pair.Before] }
            }
            if ($null -eq $change) { $unlisted[$pair.Describe()] = $true } else { $listed.Add(@{ Pair = $pair; Change = $change }) }
        }
        foreach ($name in $unlisted.get_Keys()) {
            $this.Errors.Add("$($given.DiffFile): ${name}が、$($given.ChangesFile)の変更の一覧にありません。差分のパスは、それぞれの状態のフォルダからの相対パスにしてください")
        }
        return $listed.ToArray()
    }

    [void] CheckExists([DiffSpec]$spec, [hashtable]$folders, [string]$changesFile) {
        for ($at = 0; $at -lt $spec.Changes.Length; $at++) {
            foreach ($side in 'before', 'after') {
                $path = $spec.Changes[$at].$side
                if ($null -eq $path -or $this.Store.Exists([Paths]::Join($folders[$side], $path), [ReviewInput]::IsAnywhere($spec, $side))) { continue }
                $this.Errors.Add("${changesFile}: changes[$at].${side}: $([ReviewInput]::StateNames[$side])にありません($path)")
            }
        }
    }

    [void] CheckLines([DiffSpec]$spec, [hashtable]$folders, [object[]]$listed, [string]$diffFile) {
        foreach ($file in $listed) {
            foreach ($side in 'before', 'after') {
                $path = $file.Change.$side
                if ($null -eq $path) { continue }
                $target = [Paths]::Join($folders[$side], $path)
                $current = [FileText]::Read($this.Store, $target, [ReviewInput]::IsAnywhere($spec, $side))
                if ($null -eq $current.Text) { continue }
                $line = $file.Pair.DifferingLine($side, $current.Text)
                if ($null -eq $line) { continue }
                $this.Errors.Add("${diffFile}: ${path}の$([Text]::Number($line))行目が、$([ReviewInput]::StateNames[$side])のファイル($target)と違います。差分を作った後にファイルが変わったなら、差分を作り直して、指摘の行を確かめ直してください。作り直しても違うなら、そのファイルを差分と変更の一覧から外してください")
            }
        }
    }

    [void] LoadSubject([object]$subject) {
        if ($subject -is [DiffInput]) { $this.LoadDiff($subject) } else { $this.LoadTargets($subject) }
    }

    [void] LoadFindings([object]$given) {
        $before = $this.Errors.get_Count()
        $files = [Collections.Generic.List[object]]::new()
        foreach ($path in $given.Files) {
            $text = [FileText]::ReadInput($this.Store, $this.Errors, $path, '指摘ファイル')
            if ($null -ne $text) { $files.Add([FindingsFile]::Parse($this.Errors, $text, $path, $this.Store)) }
        }
        if ($this.Errors.get_Count() -gt $before -or $this.Reader.Failed()) { return }
        $refs = [FindingsFile]::Combine($this.Errors, $files, $given.Unfinished, $this.Store)
        if ($this.Errors.get_Count() -gt $before) { return }
        foreach ($file in $files) { $this.Drafts += $file.Drafts }
        if ($null -ne $refs) { $this.LoadCriteria($refs) }
    }

    [void] LoadCriteria([object[]]$refs) {
        $loaded = [Collections.Generic.List[object]]::new()
        foreach ($ref in $refs) {
            $text = [FileText]::ReadInput($this.Store, $this.Errors, $ref.File, '観点ファイル')
            if ($null -ne $text) { $loaded.Add([LoadedCriterion]@{ Rule = [CriterionText]::ToRule($ref.File, $text, $ref.Title); Markdown = $text; Completed = $ref.Completed }) }
        }
        $this.Criteria = $loaded.ToArray()
    }

    [void] TakeSnapshots() {
        if ($null -ne $this.Diff) {
            foreach ($draft in $this.Drafts) { $this.Errors.AddRange([object[]]$draft.OutsideChangedLines($this.Diff.Changed)) }
            if ($this.Stopped()) { return }
        }
        $this.Plan = [Plan]::Of($this.Drafts, $this.Diff)
        $found = [Collections.Generic.List[object]]::new()
        foreach ($need in $this.Plan.Needs) {
            $isAnywhere = $null -ne $this.Diff -and [ReviewInput]::IsAnywhere($this.Diff.Spec, $need.Side)
            $file = [FileText]::Read($this.Store, $need.File, $isAnywhere)
            if ($null -eq $file.Text) {
                foreach ($source in $need.Sources) { $this.Errors.Add("${source}: $($file.SnapshotProblem($need))") }
            } else {
                $found.Add([Artifact]@{ Side = $need.Side; Path = $need.Path; Contents = $file.Text })
            }
        }
        if ($this.Stopped()) { return }
        $this.Artifacts = $found.ToArray()
        for ($at = 0; $at -lt $this.Drafts.Length; $at++) {
            $this.Errors.AddRange([object[]]$this.Drafts[$at].OutsideSnapshot($found[$this.Plan.DraftNeeds[$at]].Contents))
        }
        $null = $this.Stopped()
    }

    [void] Load([object]$subject, [object]$findings) {
        if ($null -ne $subject) { $this.LoadSubject($subject) }
        if ($this.Reader.Failed()) { return }
        if ($null -ne $findings) { $this.LoadFindings($findings) }
        if (-not $this.Stopped() -and $null -ne $subject -and $null -ne $findings) { $this.TakeSnapshots() }
    }
}

class FindingsInput {
    [string[]]$Files
    [string[]]$Unfinished
}

# コマンドの引数。
class Arguments {
    static [string[]]$Multiple = @('target', 'findings', 'unfinished-criterion')
    static [string[]]$DiffOptions = @('diff', 'changes', 'before-dir', 'after-dir')
    static [string]$NoResult = '--resultで結果ファイルを指定してください'
    [Reader]$Reader
    [Store]$Store
    [object]$Options = [Json]::Object()

    Arguments([Store]$store, [string[]]$given, [string[]]$allowed) {
        $this.Reader = $store.Reader
        $this.Store = $store
        $at = 0
        while ($at -lt $given.Length -and -not $this.Reader.Failed()) { $at += $this.ReadAt($given, $at, $allowed) }
    }

    static [bool] IsOption([string]$text, [string[]]$allowed) {
        return [Text]::Starts($text, '--') -and [Text]::IsOneOf($text.Substring(2), $allowed)
    }

    # at番目からのオプションを読み、使った引数の数を返す。
    [int] ReadAt([string[]]$given, [int]$at, [string[]]$allowed) {
        $arg = $given[$at]
        if (-not [Text]::Starts($arg, '--')) { $null = $this.Reader.Stop("位置引数は使えません。値の前にオプションの名前を書いてください($arg)"); return 0 }
        $equals = $arg.IndexOf([char]'=')
        $name = if ($equals -lt 0) { $arg } else { $arg.Substring(0, $equals) }
        if (-not [Arguments]::IsOption($name, $allowed)) { $null = $this.Reader.Stop("このサブコマンドに無いオプションです($name)"); return 0 }
        if ($equals -lt 0 -and ($at + 1 -ge $given.Length -or [Arguments]::IsOption($given[$at + 1], $allowed))) { $null = $this.Reader.Stop("${name}の値がありません"); return 0 }
        $value = if ($equals -lt 0) { $given[$at + 1] } else { $arg.Substring($equals + 1) }
        $option = $name.Substring(2)
        if ($value.Length -eq 0) { $null = $this.Reader.Stop("${name}の値が空です"); return 0 }
        if (-not $this.Options.Contains($option)) {
            $this.Options.Add($option, [string[]]@($value))
        } elseif ([Text]::IsOneOf($option, [Arguments]::Multiple)) {
            $this.Options[$option] = [string[]]($this.Options[$option] + $value)
        } else {
            $null = $this.Reader.Stop("${name}は1回だけ指定できます")
        }
        return $(if ($equals -lt 0) { 2 } else { 1 })
    }

    [object] First([string]$option) {
        if ($this.Options.Contains($option)) { return $this.Options[$option][0] }
        return $null
    }

    [object] InputPaths([string]$option) {
        $paths = [Collections.Generic.List[string]]::new()
        if ($this.Options.Contains($option)) { foreach ($path in $this.Options[$option]) { $paths.Add($this.Store.Locate($path, $true)) } }
        return $paths.ToArray()
    }

    # 対象のパスの配列か、DiffInputを返す。指定が無ければ$nullを返す。
    [object] Subject() {
        if ($this.Reader.Failed()) { return $null }
        $hasTarget = $this.Options.Contains('target')
        $hasDiff = $false
        foreach ($option in [Arguments]::DiffOptions) { if ($this.Options.Contains($option)) { $hasDiff = $true } }
        if (-not $hasDiff) {
            if (-not $hasTarget) { return $null }
            $paths = [Collections.Generic.List[string]]::new()
            foreach ($path in $this.Options['target']) { $paths.Add($this.Store.Locate($path, $false)) }
            return $paths.ToArray()
        }
        if ($hasTarget) { return $this.Reader.Stop('--targetと、差分のオプション(--diff、--changes、--before-dir、--after-dir)は同時に指定できません') }
        if (-not $this.Options.Contains('diff') -or -not $this.Options.Contains('changes')) {
            return $this.Reader.Stop('差分のレビューでは、--diffと--changesの両方を指定してください')
        }
        $given = [DiffInput]::new()
        $given.DiffFile = $this.InputPaths('diff')[0]
        $given.ChangesFile = $this.InputPaths('changes')[0]
        if ($this.Options.Contains('before-dir')) { $given.BeforeFolder = $this.InputPaths('before-dir')[0] }
        if ($this.Options.Contains('after-dir')) { $given.AfterFolder = $this.InputPaths('after-dir')[0] }
        return $given
    }

    [object] Findings() {
        $files = $this.InputPaths('findings')
        $unfinished = $this.InputPaths('unfinished-criterion')
        if ($files.Length -eq 0 -and $unfinished.Length -eq 0) { return $null }
        return [FindingsInput]@{ Files = $files; Unfinished = $unfinished }
    }

    [object] Result() {
        if ($this.Reader.Failed()) { return $null }
        if ($null -eq $this.First('result')) { return $this.Reader.Stop([Arguments]::NoResult) }
        return $this.Store.Locate($this.First('result'), $false)
    }

    [void] CheckReply() {
        if ($this.Reader.Failed()) { return }
        $state = $this.First('state')
        if ($null -eq $this.First('finding')) { $null = $this.Reader.Stop('--findingで返信する指摘のguidを指定してください') }
        if ($null -eq $this.First('author')) { $null = $this.Reader.Stop('--authorでエージェントの名前を指定してください') }
        if ($null -ne $state -and -not [Text]::IsOneOf($state, [Reply]::States)) { $null = $this.Reader.Stop("--stateはopenかcompletedのどちらかです($state)") }
        if ($null -eq $this.First('message')) { $null = $this.Reader.Stop('--messageで返信の文を指定してください') }
        if ([Reply]::IsBlank($this.First('message'))) { $null = $this.Reader.Stop('--messageに返信の文を書いてください') }
    }
}

class ResultFile {
    [string]$Text
    [object]$Log
    [object]$Run

    static [object] Read([Store]$store, [string]$path) {
        $bytes = $store.ReadBytes($path, $false)
        if ($store.Reader.Failed()) { return $null }
        $source = [Text]::Decode($bytes)
        $reader = [Reader]::new()
        if ($null -eq $source) { $null = $reader.Stop([Text]::NotUtf8) }
        $json = $reader.Object($reader.Json($source, '結果ファイル'), '結果ファイル')
        $found = if ($reader.Failed()) { $null } else { [SarifReader]::new($reader).ReadRun($json) }
        if ($reader.Failed()) { return $store.Reader.Stop("${path}を結果ファイルとして読み込めません: $($reader.Failure)") }
        return [ResultFile]@{ Text = $source; Log = $json; Run = $found }
    }

    # 返信を置き換えた結果の要素を返す。知らない項目と、前からある返信の書き方を保つ。
    static [object] WithReplies([object]$result, [object[]]$replies) {
        $updated = [Json]::Object()
        foreach ($entry in $result.GetEnumerator()) { if (-not [Text]::Same($entry.Key, 'suppressions')) { $updated.Add($entry.Key, $entry.Value) } }
        $suppressions = [Collections.Generic.List[object]]::new()
        if ($result.Contains('suppressions')) {
            foreach ($item in $result['suppressions']) { if (-not [SarifReader]::IsManagedSuppression($item)) { $suppressions.Add($item) } }
        }
        $suppressions.AddRange([object[]][SarifWriter]::Suppressions($replies))
        if ($result.Contains('suppressions') -or $suppressions.get_Count() -gt 0) { $updated.Add('suppressions', $suppressions.ToArray()) }
        if ($replies.Length -eq 0) { return $updated }
        $properties = [Reader]::Field($result, 'properties')
        if ($properties -isnot [Collections.IDictionary]) { $properties = [Json]::Object() }
        $props = [Reader]::Field($properties, 'reviewRun')
        if ($props -isnot [Collections.IDictionary]) { $props = [Json]::Object() }
        $raw = [Json]::Object()
        if ($props.Contains('replies')) { foreach ($item in $props['replies']) { $raw[$item['id']] = $item } }
        $written = [Collections.Generic.List[object]]::new()
        foreach ($reply in $replies) { $written.Add($(if ($raw.Contains($reply.Id)) { $raw[$reply.Id] } else { $reply.ToJson() })) }
        $updated['properties'] = [Json]::With($properties, 'reviewRun', [Json]::With($props, 'replies', $written.ToArray()))
        return $updated
    }

    [string] Render() {
        $runJson = $this.Log['runs'][0]
        $results = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $this.Run.Findings.Length; $at++) { $results.Add([ResultFile]::WithReplies($runJson['results'][$at], $this.Run.Findings[$at].Replies)) }
        $runs = [object[]]@([Json]::With($runJson, 'results', $results.ToArray()))
        return [Json]::Text([Json]::With($this.Log, 'runs', $runs)) + "`n"
    }

    # 指摘に返信を足す。
    [void] AddReply([Reader]$reader, [string]$guid, [Reply]$reply) {
        foreach ($finding in $this.Run.Findings) {
            if (-not [Text]::Same($finding.Guid, $guid)) { continue }
            $replies = [Reply]::Append($reader, $finding.Replies, $reply)
            if (-not $reader.Failed()) { $finding.Replies = $replies }
            return
        }
        $null = $reader.Fail('guid', "結果ファイルにこの指摘がありません($guid)")
    }
}

class Commands {
    static [string]$Version = '__REVIEWDESK_VERSION__'
    static [string]$Usage = @'
使い方:
  reviewdesk validate [--target <パス>...] [--diff <差分> --changes <変更一覧> [--before-dir <フォルダ>] [--after-dir <フォルダ>]] [--findings <指摘JSON>...] [--unfinished-criterion <観点ファイル>...]
  reviewdesk save (--target <パス>... | --diff <差分> --changes <変更一覧> [--before-dir <フォルダ>] [--after-dir <フォルダ>]) [--findings <指摘JSON>...] [--unfinished-criterion <観点ファイル>...] [--history <履歴フォルダ>] [--start-time <UTC日時>]
  reviewdesk findings --result <結果ファイル>
  reviewdesk reply --result <結果ファイル> --finding <指摘のguid> --author <エージェント名> [--state open|completed] --message <文>
'@
    static [string[]]$ValidateOptions = @('target', 'diff', 'changes', 'before-dir', 'after-dir', 'findings', 'unfinished-criterion')
    [Reader]$Reader = [Reader]::new()
    [Store]$Store
    # 引数の誤りで止まったか。実行してからの失敗と、終了コードを分ける。
    [bool]$IsUsage = $true

    Commands([string]$cwd) { $this.Store = [Store]::new($this.Reader, $cwd) }

    static [string] Explain([object]$failure) {
        if ($failure -is [AccessFailed]) { return "$($failure.Path)を読み書きできません: $($failure.Detail)" }
        if ($failure -is [Failures]) { return "誤りがあります。直してから、もう一度同じコマンドを実行してください:`n$($failure.Errors -join "`n")" }
        return $failure
    }

    # 引数を読み終えたら真を返し、その後の失敗を実行の失敗とする。
    [bool] Ready() {
        $this.IsUsage = $this.Reader.Failed()
        return -not $this.IsUsage
    }

    [object] Validate([string[]]$given) {
        $arguments = [Arguments]::new($this.Store, $given, [Commands]::ValidateOptions)
        $subject = $arguments.Subject()
        $findings = $arguments.Findings()
        if ($null -eq $subject -and $null -eq $findings) { $null = $this.Reader.Stop('検証する物を、--findings、--target、--diffと--changesの組のどれかで指定してください') }
        if (-not $this.Ready()) { return $null }
        $review = [ReviewInput]::new($this.Store)
        $review.Load($subject, $findings)
        return [Json]::Defined(@('ok', $true, 'findings', $review.Drafts.Length))
    }

    [object] CheckedHistory([object]$text) {
        if ($null -eq $text) { return '.review-history' }
        $path = $this.Store.Locate($text, $false)
        if ([Paths]::IsSafeRelative($path)) { return $path }
        return $this.Reader.Stop("--historyにはワークスペース内のフォルダを相対パスで指定してください($path)")
    }

    [object] CheckedStart([string]$text, [string]$now) {
        $millis = [Clock]::Millis($text)
        if ($null -eq $millis) { return $this.Reader.Stop("--start-timeが$([Clock]::Expected)($text)") }
        if ($millis -gt [Clock]::Millis($now)) { return $this.Reader.Stop("--start-timeが現在時刻より後です($text)") }
        return $millis
    }

    [void] Walk([Collections.Generic.HashSet[string]]$files, [string]$folder, [string]$history) {
        foreach ($entry in $this.Store.List($folder).GetEnumerator()) {
            $path = [Paths]::Join($folder, $entry.Key)
            if ([Text]::Same($entry.Value, 'directory')) {
                if (-not [Text]::IsOneOf($entry.Key, [Store]::SkippedFolders)) { $this.Walk($files, $path, $history) }
            } elseif ([Text]::Same($entry.Value, 'file') -and [Paths]::IsSafeRelative($path) -and -not [Paths]::IsWithin($path, $history)) {
                $null = $files.Add($path)
            }
        }
    }

    [object] SubjectOf([ReviewInput]$review, [string]$history) {
        if ($null -ne $review.Diff) {
            $spec = $review.Diff.Spec
            return [DiffSubject]@{ Before = $spec.Before; After = $spec.After; Changes = [Pair]::SortedChanges($spec.Changes); Pairs = $review.Plan.Pairs }
        }
        $files = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($target in $review.Targets) {
            if ($target.Directory) { $this.Walk($files, $target.Path, $history) } elseif (-not [Paths]::IsWithin($target.Path, $history)) { $null = $files.Add($target.Path) }
        }
        return [PathsSubject]@{ Targets = $review.Targets; Files = [Text]::Sorted($files) }
    }

    [Run] Assemble([ReviewInput]$review, [string]$history, [string]$start, [string]$end) {
        $run = [Run]@{ Guid = [Text]::Uuid(); ToolName = 'reviewdesk'; ToolVersion = [Commands]::Version; StartTime = $start; EndTime = $end; Artifacts = $review.Artifacts }
        $rules = [Collections.Generic.List[object]]::new()
        $documents = [Json]::Object()
        $unfinished = [Collections.Generic.List[string]]::new()
        foreach ($criterion in $review.Criteria) {
            if ($null -eq $criterion) { continue }
            $rules.Add($criterion.Rule)
            $documents.Add($criterion.Rule.Id, $criterion.Markdown)
            if (-not $criterion.Completed) { $unfinished.Add($criterion.Rule.Id) }
        }
        $run.Rules = $rules.ToArray()
        $run.Successful = $unfinished.get_Count() -eq 0
        if ($null -ne $review.Criteria) { $run.Criteria = [Criteria]@{ Folder = ''; Documents = $documents; Unfinished = $unfinished.ToArray() } }
        $found = [Collections.Generic.List[object]]::new()
        for ($at = 0; $at -lt $review.Drafts.Length; $at++) {
            $draft = $review.Drafts[$at]
            $found.Add([Finding]@{ Guid = [Text]::Uuid(); RuleId = $draft.RuleId; Level = $draft.Level; Message = $draft.Message; Artifact = $review.Plan.DraftNeeds[$at]; Region = $draft.Region; Fix = $draft.Fix })
        }
        $run.Findings = $found.ToArray()
        $run.Subject = $this.SubjectOf($review, $history)
        return $run
    }

    [object] NewResultFile([string]$history, [long]$millis) {
        $stamp = [Clock]::LocalStamp($millis)
        for ($attempt = 0; $attempt -lt 16; $attempt++) {
            $file = "$history/$stamp-$([Text]::Random(2)).reviewdesk.sarif"
            if (-not $this.Store.Exists($file, $false)) { return $file }
        }
        return $this.Reader.Stop([AccessFailed]::new($history, '新しい実行IDを決められませんでした'))
    }

    [object] Save([string[]]$given) {
        $arguments = [Arguments]::new($this.Store, $given, [string[]]([Commands]::ValidateOptions + 'history' + 'start-time'))
        $subject = $arguments.Subject()
        $findings = $arguments.Findings()
        if ($null -eq $subject) { $null = $this.Reader.Stop('レビューの対象を、--targetか、--diffと--changesの組で指定してください') }
        if ($null -eq $findings) { $null = $this.Reader.Stop('--findingsか--unfinished-criterionを1つ以上指定してください') }
        if (-not $this.Ready()) { return $null }
        $history = $this.CheckedHistory($arguments.First('history'))
        $end = [Clock]::Now()
        $start = if ($null -eq $arguments.First('start-time')) { $end } else { $arguments.First('start-time') }
        $millis = $this.CheckedStart($start, $end)
        if ($this.Reader.Failed()) { return $null }
        $review = [ReviewInput]::new($this.Store)
        $review.Load($subject, $findings)
        if ($this.Reader.Failed()) { return $null }
        $run = $this.Assemble($review, $history, $start, $end)
        $file = $this.NewResultFile($history, $millis)
        if ($this.Reader.Failed()) { return $null }
        $this.Store.Replace($file, [SarifWriter]::new($run).Render())
        return [Json]::Defined(@('ok', $true, 'resultFile', $file, 'successful', $run.Successful, 'findings', $run.Findings.Length))
    }

    [object] ReadCurrents([Run]$run) {
        $currents = [Json]::Object()
        foreach ($finding in $run.Findings) {
            $path = [FindingViews]::WorkspaceFile($run, $run.Artifacts[$finding.Artifact].Path)
            if ($null -eq $path -or $currents.Contains($path)) { continue }
            $bytes = if ($this.Store.Exists($path, $false)) { , $this.Store.ReadBytes($path, $false) }
            if ($this.Reader.Failed()) { return $null }
            $currents.Add($path, $(if ($null -ne $bytes) { [Text]::Decode($bytes) }))
        }
        return $currents
    }

    # レビューしたファイルがあるフォルダを、作業ディレクトリ、結果ファイルに近い順のフォルダの順に探す。
    [string] ReviewedFolder([string]$file, [string[]]$reviewed) {
        $folders = [Collections.Generic.List[string]]::new()
        $folders.Add('')
        for ($end = $file.LastIndexOf([char]'/'); $end -gt 0; $end = $file.LastIndexOf([char]'/', $end - 1)) { $folders.Add($file.Substring(0, $end)) }
        foreach ($folder in $folders) {
            foreach ($path in $reviewed) {
                if ($this.Store.Exists([Paths]::Join($folder, $path), $false)) { return $folder }
                if ($this.Reader.Failed()) { return '' }
            }
        }
        return ''
    }

    [object] Findings([string[]]$given) {
        $file = [Arguments]::new($this.Store, $given, @('result')).Result()
        if (-not $this.Ready()) { return $null }
        $result = [ResultFile]::Read($this.Store, $file)
        if ($this.Reader.Failed()) { return $null }
        $currents = $this.ReadCurrents($result.Run)
        if ($this.Reader.Failed()) { return $null }
        $folder = $this.ReviewedFolder($file, [string[]]$currents.get_Keys())
        if ($folder.Length -gt 0) { $null = $this.Reader.Stop("レビューしたファイルが、作業ディレクトリに1つも無く、${folder}にあります。${folder}を作業ディレクトリにして実行し直してください") }
        if ($this.Reader.Failed()) { return $null }
        $views = [FindingViews]::new($result.Run, $currents)
        $list = [Collections.Generic.List[object]]::new()
        foreach ($finding in $result.Run.Findings) { $list.Add($views.View($finding)) }
        return [Json]::Defined(@('ok', $true, 'resultFile', $file, 'open', $result.Run.OpenCount(), 'findings', $list.ToArray()))
    }

    [object] NewReply([Reader]$reader, [string]$id, [Arguments]$arguments) {
        $checked = [Reader]::new()
        $reply = [Reply]::Of($checked, $id, [Clock]::Now(), $arguments.First('author'), 'agent', $arguments.First('state'), $arguments.First('message'))
        if ($checked.Failed()) { return $reader.Stop($checked.Failure[1]) }
        return $reply
    }

    [object] Reply([string[]]$given) {
        $arguments = [Arguments]::new($this.Store, $given, @('result', 'finding', 'author', 'state', 'message'))
        $file = $arguments.Result()
        $arguments.CheckReply()
        if (-not $this.Ready()) { return $null }
        $real = $this.Store.RealWorkspacePath($file)
        if ($this.Reader.Failed()) { return $null }
        $lock = [ResultLock]::Take($this.Store, $real)
        if ($null -eq $lock) { return $null }
        try {
            return $this.WriteReply($file, $real, $arguments)
        } finally {
            $lock.Release()
        }
    }

    # 返信を足して書く。書く前に他の返信が書き込まれていれば、読むところからやり直す。
    [object] WriteReply([string]$given, [string]$file, [Arguments]$arguments) {
        $id = [Text]::Uuid()
        $guid = $arguments.First('finding')
        $result = [ResultFile]::Read($this.Store, $file)
        while (-not $this.Reader.Failed()) {
            $checked = [Reader]::new()
            $isKnown = $false
            foreach ($finding in $result.Run.Findings) { if ([Text]::Same($finding.Guid, $guid)) { $isKnown = $true } }
            $reply = if ($isKnown) { $this.NewReply($checked, $id, $arguments) }
            if (-not $checked.Failed()) { $result.AddReply($checked, $guid, $reply) }
            if ($checked.Failed()) { return $this.Reader.Stop("${file}に返信を書き込めません: $($checked.Failure)") }
            $latest = [ResultFile]::Read($this.Store, $file)
            if ($this.Reader.Failed()) { return $null }
            if ([Text]::Same($latest.Text, $result.Text)) {
                $this.Store.Replace($file, $result.Render())
                return [Json]::Defined(@('ok', $true, 'resultFile', $given, 'open', $result.Run.OpenCount(), 'guid', $guid, 'reply', $reply.ToJson()))
            }
            $result = $latest
        }
        return $null
    }

    [object] Dispatch([string]$name, [string[]]$given) {
        if ([Text]::Same($name, 'validate')) { return $this.Validate($given) }
        if ([Text]::Same($name, 'save')) { return $this.Save($given) }
        if ([Text]::Same($name, 'findings')) { return $this.Findings($given) }
        if ([Text]::Same($name, 'reply')) { return $this.Reply($given) }
        if ($name.Length -eq 0) { return $this.Reader.Stop('サブコマンドを指定してください') }
        return $this.Reader.Stop("不明なサブコマンドです($name)")
    }

    # 終了コードと、書き出すJSONの文を返す。
    static [object] Main([string[]]$argv, [string]$cwd) {
        $commands = [Commands]::new($cwd)
        $name = if ($argv.Length -gt 0) { $argv[0] } else { '' }
        $given = [string[]]::new([math]::Max(0, $argv.Length - 1))
        if ($given.Length -gt 0) { [Array]::Copy($argv, 1, $given, 0, $given.Length) }
        $output = $commands.Dispatch($name, $given)
        if (-not $commands.Reader.Failed()) { return @(0, [Json]::Text($output)) }
        $text = [Commands]::Explain($commands.Reader.Failure)
        if ($commands.IsUsage) { $text += "`n" + [Commands]::Usage.Replace("`r", '') }
        return @($(if ($commands.IsUsage) { 2 } else { 1 }), [Json]::Text([Json]::Defined(@('ok', $false, 'error', $text))))
    }
}

# PowerShell 5.1は、空の引数と、引用符を含む引数を壊して渡す。CommandLineToArgvWの規則で自分で組み立てる。
function Join-NativeArgument([string[]]$Values) {
    $quoted = foreach ($value in $Values) {
        '"' + [regex]::Replace([regex]::Replace($value, '(\\*)"', '$1$1\"'), '(\\+)\z', '$1$1') + '"'
    }
    $quoted -join ' '
}

function Invoke-Node([string]$Node, [string[]]$Values, [string]$Cwd) {
    $start = [Diagnostics.ProcessStartInfo]::new($Node, (Join-NativeArgument $Values))
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
    $start.WorkingDirectory = $Cwd
    $process = [Diagnostics.Process]::Start($start)
    $output = $process.StandardOutput.ReadToEnd()
    $process.WaitForExit()
    $process.ExitCode
    $output
}

# reviewdesk.mjsが使う構文と関数のあるnodeのパスを返す。
function Find-Node([string]$Cwd) {
    if (-not [IO.File]::Exists([IO.Path]::Combine($PSScriptRoot, 'reviewdesk.mjs'))) { return }
    $command = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $command) { return }
    try {
        $exitCode, $null = Invoke-Node $command.Source @('-e', 'process.exit([].toSorted ? 0 : 1)') $Cwd
        if ($exitCode -eq 0) { $command.Source }
    } catch {
        return
    }
}

function Invoke-Reviewdesk([string[]]$Values) {
    $cwd = (Get-Location -PSProvider FileSystem).ProviderPath
    $node = Find-Node $cwd
    if ($node) { return Invoke-Node $node (@([IO.Path]::Combine($PSScriptRoot, 'reviewdesk.mjs')) + $Values) $cwd }
    try {
        [Commands]::Main($Values, $cwd)
    } catch {
        1
        [Json]::Text([Json]::Defined(@('ok', $false, 'error', [Store]::Detail($_))))
    }
}

$given = [string[]]@(foreach ($value in $args) { $value -join ',' })
$exitCode, $output = Invoke-Reviewdesk $given
$previousEncoding = [Console]::OutputEncoding
try {
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    Write-Output $output.TrimEnd("`r", "`n")
} finally {
    [Console]::OutputEncoding = $previousEncoding
}
exit $exitCode
