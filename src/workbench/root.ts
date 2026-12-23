import fs from "node:fs";
import path from "node:path";

/** The workbench only touches files inside one folder (the sandbox). */
export class Root {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = fs.realpathSync(path.resolve(dir));
  }

  /** Accepts "site/index.html", "sandbox/site/index.html" or an absolute path inside the folder. */
  private locate(given: string): string {
    const direct = path.resolve(this.dir, given);
    const base = path.basename(this.dir);
    const stripped = given.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!path.isAbsolute(given) && !fs.existsSync(direct) && stripped.startsWith(`${base}/`)) {
      return path.resolve(this.dir, stripped.slice(base.length + 1));
    }
    return direct;
  }

  private assertInside(real: string, given: string) {
    if (real !== this.dir && !real.startsWith(this.dir + path.sep)) {
      throw new Error(`"${given}" is outside the allowed folder`);
    }
  }

  existing(given: string): string {
    const p = this.locate(given);
    this.assertInside(p, given);
    if (!fs.existsSync(p)) throw new Error(`"${given}" does not exist in the allowed folder`);
    const real = fs.realpathSync(p); // follows symlinks, so a link can't lead outside
    this.assertInside(real, given);
    return real;
  }

  /** A path to write: its nearest existing parent must be inside the folder and so must an existing target. */
  writable(given: string, extension: string | string[]): string {
    const p = this.locate(given);
    this.assertInside(p, given);
    const allowed = [extension].flat();
    if (!allowed.includes(path.extname(p).toLowerCase())) throw new Error(`"${given}" must end in ${allowed.join(", ")}`);
    let parent = path.dirname(p);
    while (!fs.existsSync(parent)) parent = path.dirname(parent);
    this.assertInside(fs.realpathSync(parent), given);
    if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`"${given}" is a link; refusing to write through it`);
    return p;
  }

  read(given: string): string {
    return fs.readFileSync(this.existing(given), "utf8");
  }

  relative(abs: string): string {
    return path.relative(this.dir, abs).replace(/\\/g, "/");
  }
}
