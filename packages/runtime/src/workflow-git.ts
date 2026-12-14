import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { devNull } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { matchesBranchPattern } from "../../core/src/index.ts";
import { findRepository, gitDirectories } from "./repository.ts";
import { pathInRoot } from "./workflow-files.ts";
import type { BundleGit } from "./workflow-records-v2.ts";

const exec = promisify(execFile);

async function withBase(run: string, base: string, label: string,
                        verify?: (git: (...args: string[]) => Promise<Buffer>, scratch: string) => Promise<void>) {
  const repo = await findRepository(process.cwd(), { directory: true });
  if (!repo) throw new Error(`${label}: validate from a Git checkout containing the approved base revision.`);
  const { commonDir } = await gitDirectories(repo);
  const objects = join(commonDir, "objects");
  if (/[\r\n]/u.test(objects)) throw new Error(`${label}: unsupported Git object directory path.`);

  const scratch = join(run, `.verify-${randomUUID()}`);
  await mkdir(scratch, { mode: 0o700 });
  const git = async (...args: string[]) => (await exec("git", [
    "--no-pager", `--git-dir=${scratch}`, "-c", `core.hooksPath=${devNull}`,
    "-c", `core.attributesFile=${devNull}`, "-c", "core.ignoreCase=false",
    // The borrowed object store may hold a commit-graph; read parents and trees from the commits themselves.
    "-c", "core.commitGraph=false", ...args,
  ], {
    cwd: scratch, encoding: "buffer",
    env: {
      PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull,
      GIT_ATTR_NOSYSTEM: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0",
    },
  })).stdout;
  try {
    // Use only the checkout's object store, not its config, refs, worktree, or index.
    await git("init", "--bare", "--quiet", "--template=", `--object-format=${base.length === 64 ? "sha256" : "sha1"}`);
    await writeFile(join(scratch, "objects/info/alternates"), `${objects}\n`, { flag: "wx" });
    const type = await git("cat-file", "-t", base).catch(() => undefined);
    if (type?.toString() !== "commit\n") {
      throw new Error(`${label}: base revision must identify a local Git commit; use a checkout containing ${base}.`);
    }
    await verify?.(git, scratch);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function checkBase(run: string, base: string, label: string) {
  await withBase(run, base, label);
}

/** Where a patch may change files: only the approved target paths, or any file in the repository. */
export type PatchScope = readonly string[] | "repository";

function pathsIn(bytes: Buffer, label: string, scope: PatchScope) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes).split("\0").filter(Boolean);
  } catch {
    throw new Error(`${label}: Git reported a non-UTF-8 path${scope === "repository" ? "" : " outside the approved target paths"}.`);
  }
}

/** The paths of git apply --numstat -z output. */
const numstatPaths = (bytes: Buffer, label: string, scope: PatchScope) =>
  pathsIn(bytes, label, scope).map((row) => row.replace(/^[^\t]*\t[^\t]*\t/u, ""));

/** A safe relative path that is not in a Git directory, so the patch stays in the work tree. */
const inRepository = (path: string) =>
  pathInRoot.safeParse(path).success && !path.split("/").some((part) => part.toLowerCase() === ".git");

/** Refuses the first path the scope does not allow. */
function checkScope(paths: string[], scope: PatchScope, label: string) {
  const approved = scope === "repository" ? undefined : new Set(scope);
  for (const path of paths) {
    if (approved ? !approved.has(path) : !inRepository(path)) {
      throw new Error(`${label}: ${approved ? "outside approved target paths" : "outside the repository"}: ${JSON.stringify(path)}.`);
    }
  }
}

/**
 * Refuses a patch that does not apply to base, changes nothing, or touches a path outside its scope: the approved target
 * paths, or with "repository", any file in the work tree.
 */
export async function checkPatch(run: string, base: string, label: string, bytes: Buffer, scope: PatchScope) {
  if (scope !== "repository" && !scope.length) {
    throw new Error(`${label}: no target paths are approved; prepare a bundle with explicit file targets.`);
  }
  await withBase(run, base, label, async (git, scratch) => {
    const patch = join(scratch, "submission.diff");
    await writeFile(patch, bytes, { flag: "wx" });
    if (scope === "repository") {
      // Git refuses to apply a path outside the work tree; list the paths first so the refusal names the path.
      const listed = await git("apply", "--numstat", "-z", "--", patch).catch(() => {
        throw new Error(`${label}: patch does not apply to the approved base revision ${base}.`);
      });
      checkScope(numstatPaths(listed, label, scope), scope, label);
    }
    let stats, changed;
    try {
      await git("read-tree", base);
      stats = await git("apply", "--cached", "--numstat", "-z", "--apply", "--", patch);
      // A rename is a deletion and an addition here, so scope covers both names.
      changed = await git("diff-index", "--cached", "--name-only", "--no-renames", "-z", base, "--");
    } catch {
      throw new Error(`${label}: patch does not apply to the approved base revision ${base}.`);
    }
    const changedPaths = pathsIn(changed, label, scope);
    checkScope([...changedPaths, ...numstatPaths(stats, label, scope)], scope, label);
    if (!changedPaths.length) throw new Error(`${label}: patch does not change the approved base revision.`);
  });
}

/**
 * The short name of the branch HEAD points to in the Git checkout of the working directory, or null when HEAD is
 * detached. Git answers, so ref storage such as reftable, whose HEAD file names no real branch, is read correctly.
 */
export async function checkedOutBranch(label: string): Promise<string | null> {
  const repo = await findRepository(process.cwd(), { directory: true });
  if (!repo) throw new Error(`${label}: start the run from the Git checkout it works in, to record its base branch.`);
  const { gitDir } = await gitDirectories(repo);
  const unreadable = () => new Error(`${label}: cannot read the branch HEAD points to in ${repo.root}.`);
  let branch;
  try {
    // --git-dir pins the checkout found above, so Git never discovers an enclosing repository instead.
    // Without --short: it would qualify the name ("heads/release") when a tag or other ref shares it.
    branch = (await exec("git", ["--no-pager", `--git-dir=${gitDir}`, "symbolic-ref", "--quiet", "HEAD"], {
      cwd: repo.root, encoding: "utf8",
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull, GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0" },
    })).stdout.replace(/\n$/u, "");
  } catch (error) {
    // Exit 1 without a message is a detached HEAD.
    const failure = error as { code?: number | string; stderr?: string };
    if (failure.code === 1 && !failure.stderr) return null;
    throw unreadable();
  }
  const name = /^refs\/heads\/(.+)$/u.exec(branch)?.[1];
  if (name === undefined || name === ".invalid" || /[\r\n]/u.test(name)) throw unreadable();
  return name;
}

/** What a pull-request submission says was pushed and opened, with its description's bytes. */
export type PullRequest = { patchSha256: string; branch: string; headRevision: string; url: string; description: Buffer };

/** Prefixes Git expands a branch argument through, so pushing to "heads/main" updates main. */
const refPrefix = /^(?:refs|heads|tags|remotes)\//iu;

/**
 * Refuses a pull request unless its URL is https without credentials, a query or a fragment, its description is not
 * blank, its branch is a short branch name other than main, master and the branch the run started from (none when HEAD
 * was detached), compared without regard to case, and its head is one local commit whose only parent is base and whose
 * tree is base's tree with the accepted patch applied. With the Project's Git workflow, the branch must also not be its
 * base branch, compared without regard to case, nor match any of its protected branches. It never contacts a remote,
 * and what is checked out now does not matter.
 */
export async function checkPullRequest(run: string, input: PullRequest, acceptedPatch: { sha256: string; bytes: Buffer },
                                       base: string, startBranch: string | null, project: BundleGit | undefined, label: string) {
  if (input.patchSha256 !== acceptedPatch.sha256) throw new Error(`${label}: patchSha256 must name the accepted patch input.`);
  let url: URL | undefined;
  try {
    url = new URL(input.url);
  } catch {
    // Reported below with the other URLs that are not https.
  }
  if (url?.protocol !== "https:") throw new Error(`${label}: url must be an https URL.`);
  if (url.username || url.password || /[?#]/u.test(input.url)) throw new Error(`${label}: url must not carry credentials, a query or a fragment.`);
  if (!input.description.toString("utf8").trim()) throw new Error(`${label}: description must not be empty.`);
  const { branch, headRevision: head } = input;
  await withBase(run, base, label, async (git, scratch) => {
    // --branch refuses names such as HEAD or -x; the echo must be the name itself, not an expansion such as @{-1}.
    // "@" passes it but means HEAD wherever Git reads a revision; HEAD is refused here whatever the Git version.
    const valid = branch !== "@" && branch.toUpperCase() !== "HEAD" &&
      await git("check-ref-format", "--branch", branch).then((out) => out.toString() === `${branch}\n`, () => false);
    if (!valid) throw new Error(`${label}: branch ${JSON.stringify(branch)} is not a valid branch name.`);
    if (refPrefix.test(branch)) {
      throw new Error(`${label}: branch ${JSON.stringify(branch)} must be a short branch name, not starting with refs/, heads/, tags/ or remotes/.`);
    }
    // Branch names differ only in case on a case-insensitive file system or forge, so compare them without case.
    const name = branch.toLowerCase();
    if (name === "main" || name === "master") throw new Error(`${label}: branch must not be main or master.`);
    if (startBranch !== null && name === startBranch.toLowerCase()) {
      throw new Error(`${label}: branch must not be ${JSON.stringify(startBranch)}, the branch the run started from.`);
    }
    if (project && name === project.baseBranch.toLowerCase()) {
      throw new Error(`${label}: branch must not be ${JSON.stringify(project.baseBranch)}, the Project's base branch.`);
    }
    const guarded = project?.protectedBranches.find((pattern) => matchesBranchPattern(branch, pattern));
    if (guarded !== undefined) {
      throw new Error(`${label}: branch ${JSON.stringify(branch)} matches the Project's protected branch ${JSON.stringify(guarded)}.`);
    }
    const type = await git("cat-file", "-t", head).catch(() => undefined);
    if (type?.toString() !== "commit\n") throw new Error(`${label}: headRevision must identify a local Git commit.`);
    // Exactly one commit on base: no other change, even one later reverted, and no merged history can come with it.
    // head is a full commit ID (the schema says so), so it can't be read as an option.
    const parents = (await git("rev-parse", `${head}^@`)).toString().split("\n").filter(Boolean);
    if (parents.length !== 1 || parents[0] !== base) {
      throw new Error(`${label}: headRevision must be one commit whose only parent is baseRevision.`);
    }
    const patch = join(scratch, "accepted.diff");
    await writeFile(patch, acceptedPatch.bytes, { flag: "wx" });
    let expected;
    try {
      await git("read-tree", base);
      await git("apply", "--cached", "--", patch);
      expected = await git("write-tree");
    } catch {
      throw new Error(`${label}: the accepted patch no longer applies to the approved base revision ${base}.`);
    }
    const actual = await git("rev-parse", "--verify", "--end-of-options", `${head}^{tree}`);
    if (!actual.equals(expected)) {
      throw new Error(`${label}: headRevision's tree must be the base tree with the accepted patch applied.`);
    }
  });
}
