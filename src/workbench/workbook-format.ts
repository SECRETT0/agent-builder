import * as XLSX from "@e965/xlsx";

/** Bold headings with a line under them, and a frozen first row. The Excel library writes values and number formats only, so this edits the finished file. */
export function styleWorkbook(xlsx: Buffer, plainSheets: number[] = []): Buffer {
  const zip = XLSX.CFB.read(xlsx, { type: "buffer" });
  const edit = (name: string, change: (xml: string) => string): boolean => {
    const entry = XLSX.CFB.find(zip, name);
    if (!entry) return false;
    entry.content = Buffer.from(change(Buffer.from(entry.content as Uint8Array).toString("utf8")), "utf8");
    entry.size = entry.content.length;
    return true;
  };
  let bold = -1;
  edit("/xl/styles.xml", (xml) => {
    const count = Number(/<cellXfs count="(\d+)"/.exec(xml)?.[1]);
    const out = xml
      .replace(/<fonts count="1">(<font>)([\s\S]*?<\/font>)<\/fonts>/, '<fonts count="2">$1$2<font><b/>$2</fonts>')
      .replace(/<borders count="1">([\s\S]*?)<\/borders>/, '<borders count="2">$1<border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>')
      .replace(/<cellXfs count="\d+">([\s\S]*?)<\/cellXfs>/, `<cellXfs count="${count + 1}">$1<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>`);
    if (!count || !out.includes('fonts count="2"') || !out.includes('borders count="2"')) return xml;
    bold = count;
    return out;
  });
  if (bold < 0) return xlsx;
  for (let i = 1; edit(`/xl/worksheets/sheet${i}.xml`, (xml) => plainSheets.includes(i) ? xml : xml
    .replace(/<row r="1"[^>]*>[\s\S]*?<\/row>/, (row) => row.replace(/<c r="([A-Z]+1)"(?: s="\d+")?/g, `<c r="$1" s="${bold}"`))
    .replace(/<sheetView ([^>]*)\/>/, '<sheetView $1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>')); i++);
  return XLSX.CFB.write(zip, { type: "buffer", fileType: "zip", compression: true }) as Buffer;
}

type Value = number | string | boolean;
type Cell = string | number | undefined;

/** Works out a calculator sheet, so that previews and phones that don't calculate still show the results. Undefined where it can't. */
export function evaluate(rows: Cell[][]): (Value | undefined)[][] {
  const done = new Map<string, Value | undefined>(), busy = new Set<string>();
  const cell = (x: number, y: number): Value => {
    const raw = rows[y]?.[x], key = `${x},${y}`;
    if (typeof raw !== "string" || !raw.startsWith("=")) return raw ?? 0;
    if (!done.has(key)) {
      if (busy.has(key)) throw new Error("circular");
      busy.add(key);
      done.set(key, formula(raw.slice(1)));
      busy.delete(key);
    }
    return done.get(key)!;
  };
  const at = (ref: string) => XLSX.utils.decode_cell(ref.replace(/\$/g, "").toUpperCase());
  const num = (v: Value): number => {
    const n = typeof v === "string" ? NaN : Number(v);
    if (!Number.isFinite(n)) throw new Error("not a number");
    return n;
  };

  function formula(source: string): Value {
    const tokens = source.match(/"(?:[^"]|"")*"|\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|[A-Za-z]+|\d+(?:\.\d+)?|\.\d+|<=|>=|<>|[-+*/^&%(),<>=]|\S/g) ?? [];
    let i = 0;
    const next = (t: string) => tokens[i] === t && ++i > 0;
    const need = (t: string) => { if (!next(t)) throw new Error(`expected ${t}`); };

    const compare = (): Value => {
      let a = join();
      for (let op = tokens[i]; ["=", "<>", "<", ">", "<=", ">="].includes(op); op = tokens[i]) {
        i++;
        const b = join();
        if (typeof a !== typeof b) throw new Error("mixed comparison");
        a = op === "=" ? a === b : op === "<>" ? a !== b : op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : a >= b;
      }
      return a;
    };
    const join = (): Value => { let a = add(); while (next("&")) a = `${a}${add()}`; return a; };
    const add = (): Value => { let a = times(); for (;;) { if (next("+")) a = num(a) + num(times()); else if (next("-")) a = num(a) - num(times()); else return a; } };
    const times = (): Value => { let a = power(); for (;;) { if (next("*")) a = num(a) * num(power()); else if (next("/")) a = num(num(a) / num(power())); else return a; } };
    const power = (): Value => { let a = sign(); while (next("^")) a = num(num(a) ** num(sign())); return a; };
    const sign = (): Value => { if (next("-")) return -num(sign()); if (next("+")) return sign(); let a = atom(); while (next("%")) a = num(a) / 100; return a; };
    const atom = (): Value => {
      const t = tokens[i++];
      if (t === undefined) throw new Error("ended early");
      if (t === "(") { const v = compare(); need(")"); return v; }
      if (t.startsWith('"')) return t.slice(1, -1).replace(/""/g, '"');
      if (/^[\d.]/.test(t)) return Number(t);
      if (/^(true|false)$/i.test(t)) return /^t/i.test(t);
      if (/^\$?[A-Za-z]+\$?\d+$/.test(t)) { const c = at(t); return cell(c.c, c.r); }
      if (tokens[i] !== "(") throw new Error(`unknown ${t}`);
      return call(t.toUpperCase());
    };
    const call = (name: string): Value => {
      need("(");
      const args: Value[][] = [];
      while (!next(")")) {
        if (args.length) need(",");
        const range = /^([^:]+):([^:]+)$/.exec(tokens[i] ?? "");
        if (range && !tokens[i].startsWith('"')) {
          i++;
          const a = at(range[1]), b = at(range[2]), values: Value[] = [];
          for (let y = a.r; y <= b.r; y++) for (let x = a.c; x <= b.c; x++) if (name === "SUMPRODUCT" || rows[y]?.[x] !== undefined) values.push(cell(x, y));
          args.push(values);
        } else args.push([compare()]);
      }
      const nums = args.flat().filter((v): v is number => typeof v === "number"), [a, b] = args.map((v) => v[0]);
      const round = (how: (n: number) => number) => { const p = 10 ** num(b ?? 0), n = num(a); return Math.sign(n) * how(Number((Math.abs(n) * p).toPrecision(15))) / p; };
      switch (name) {
        case "SUM": return nums.reduce((s, n) => s + n, 0);
        case "COUNT": return nums.length;
        case "AVERAGE": return num(nums.reduce((s, n) => s + n, 0) / nums.length);
        case "MIN": return nums.length ? Math.min(...nums) : 0;
        case "MAX": return nums.length ? Math.max(...nums) : 0;
        case "MEDIAN": { const s = nums.sort((x, y) => x - y), m = s.length >> 1; return num(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2); }
        case "ABS": return Math.abs(num(a));
        case "ROUND": return round(Math.round);
        case "ROUNDUP": return round(Math.ceil);
        case "ROUNDDOWN": return round(Math.floor);
        case "IF": return a ? b ?? true : args[2]?.[0] ?? false;
        case "AND": return args.flat().every(Boolean);
        case "OR": return args.flat().some(Boolean);
        case "NOT": return !a;
        case "SUMPRODUCT": {
          if (new Set(args.map((v) => v.length)).size !== 1) throw new Error("uneven ranges");
          return args[0].reduce<number>((s, _, k) => s + args.reduce((p, v) => p * (typeof v[k] === "number" ? v[k] : 0), 1), 0);
        }
        default: throw new Error(`unknown ${name}`);
      }
    };
    const value = compare();
    if (i < tokens.length) throw new Error("left over");
    return value;
  }

  return rows.map((r, y) => r.map((_, x) => { try { return cell(x, y); } catch { busy.clear(); return undefined; } }));
}
