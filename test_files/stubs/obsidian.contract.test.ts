/**
 * Obsidian stub contract (ADR 0014).
 *
 * Each expectation records a behavior observed in real Obsidian, and the
 * version it was observed on. The stub (`obsidian.ts`) and the DOM polyfills
 * (`../unit/test-dom-polyfills.ts`) must pass every expectation here.
 *
 * Add the expectation before changing the stub. Use the console probes in
 * `obsidian-console-probes.md` to observe the behavior, and name the version.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AbstractInputSuggest,
  App,
  Component,
  debounce,
  getLanguage,
  ItemView,
  MarkdownRenderer,
  Menu,
  Modal,
  Notice,
  Platform,
  Plugin,
  Scope,
  Setting,
  TFolder,
  __resetObsidianLanguage,
  __resetObsidianVersion,
  __setObsidianLanguage,
  __setObsidianVersion,
  apiVersion,
  moment,
  normalizePath,
  requireApiVersion,
  setIcon,
  type ButtonComponent,
  type MenuItem,
  type SearchComponent,
  type WorkspaceLeaf,
  requestUrl,
  setRequestUrlHandler,
} from "obsidian";

// The real `obsidian` types `moment` as the moment namespace, which TypeScript
// does not treat as callable; the stub and production cast it the same way.
type MomentFactory = (input?: Date) => { format: (format: string) => string };
const callMoment = moment as unknown as MomentFactory;

describe("Obsidian stub contract", () => {
  describe("globals", () => {
    // Observed on Obsidian 1.14.4 desktop: in the main window,
    // `activeDocument === document` is true.
    it("activeDocument is the main window's document", () => {
      expect(activeDocument).toBe(document);
    });
  });

  describe("version", () => {
    afterEach(() => {
      __resetObsidianVersion();
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the exported `apiVersion`
    // is the running app version, read from Settings -> About.
    it("exports apiVersion as the running app version", () => {
      expect(apiVersion).toBe("1.14.4");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): true for every version at
    // or below the running one, false above it.
    it.each(["1.0.0", "1.8.7", "1.13.7", "1.14.3", "1.14.4"])(
      "returns true for %s on 1.14.4",
      (version) => {
        expect(requireApiVersion(version)).toBe(true);
      },
    );

    it.each(["1.14.5", "1.15.0", "2.0.0"])(
      "returns false for %s on 1.14.4",
      (version) => {
        expect(requireApiVersion(version)).toBe(false);
      },
    );

    // Stub tooling, not an Obsidian behavior: the hook lets a test pretend the
    // app is another version, so minimum-version paths stay testable.
    it("switches the running version through the test hook", () => {
      __setObsidianVersion("1.8.7");
      expect(apiVersion).toBe("1.8.7");

      __resetObsidianVersion();
      expect(apiVersion).toBe("1.14.4");
    });

    it("follows the version hook", () => {
      __setObsidianVersion("1.8.7");
      expect(requireApiVersion("1.8.7")).toBe(true);
      expect(requireApiVersion("1.8.8")).toBe(false);
    });
  });

  describe("getLanguage", () => {
    afterEach(() => {
      __resetObsidianLanguage();
    });

    // Documented in obsidian.d.ts (@since 1.8.7): "Defaults to 'en'". Not yet
    // observed through a console probe on a real install.
    it("defaults to en", () => {
      expect(getLanguage()).toBe("en");
    });

    // Stub tooling, not an Obsidian behavior: the hook lets a test pretend the
    // app language is another one.
    it("follows the language hook", () => {
      __setObsidianLanguage("ru");
      expect(getLanguage()).toBe("ru");

      __resetObsidianLanguage();
      expect(getLanguage()).toBe("en");
    });
  });

  describe("debounce", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `debounce` returns a
    // callable whose own `cancel` and `run` are functions; a call and a
    // `cancel` both return the debouncer itself.
    it("returns a callable with cancel and run that return itself", () => {
      const debounced = debounce((value: string) => value, 10, true);

      expect(typeof debounced).toBe("function");
      expect(typeof debounced.cancel).toBe("function");
      expect(typeof debounced.run).toBe("function");
      expect(debounced("x")).toBe(debounced);
      expect(debounced.cancel()).toBe(debounced);
    });

    // Observed on 1.14.4 (Windows): with `resetTimer` true, each call restarts
    // the wait, so a burst fires once after the last call with its arguments.
    it("fires once after the last call when resetTimer is true", () => {
      const calls: string[] = [];
      const debounced = debounce(
        (value: string) => calls.push(value),
        60,
        true,
      );

      debounced("a");
      vi.advanceTimersByTime(20);
      debounced("b");
      vi.advanceTimersByTime(120);

      expect(calls).toEqual(["b"]);
    });

    it("fires for each burst separated by more than the timeout", () => {
      const calls: string[] = [];
      const debounced = debounce(
        (value: string) => calls.push(value),
        40,
        true,
      );

      debounced("x");
      vi.advanceTimersByTime(90);
      debounced("y");
      vi.advanceTimersByTime(90);

      expect(calls).toEqual(["x", "y"]);
    });

    // Observed on 1.14.4 (Windows): with `resetTimer` false, the first call
    // fixes the deadline; a later call supplies the trailing arguments but
    // does not push the call back.
    it("keeps the first call's deadline when resetTimer is false", () => {
      const calls: string[] = [];
      const debounced = debounce(
        (value: string) => calls.push(value),
        80,
        false,
      );

      debounced("a");
      vi.advanceTimersByTime(30);
      debounced("b");
      vi.advanceTimersByTime(20);
      expect(calls).toEqual([]);

      vi.advanceTimersByTime(30);
      expect(calls).toEqual(["b"]);
    });

    // Observed on 1.14.4 (Windows): `cancel` drops a pending call.
    it("cancels a pending call", () => {
      const calls: string[] = [];
      const debounced = debounce(
        (value: string) => calls.push(value),
        40,
        true,
      );

      debounced("a");
      debounced.cancel();
      vi.advanceTimersByTime(90);

      expect(calls).toEqual([]);
    });

    // Observed on 1.14.4 (Windows): `cancel` with nothing pending neither
    // throws nor breaks the debouncer.
    it("is a no-op to cancel with nothing pending and stays usable", () => {
      const calls: string[] = [];
      const debounced = debounce(
        (value: string) => calls.push(value),
        40,
        true,
      );

      expect(() => debounced.cancel()).not.toThrow();
      debounced("a");
      debounced.cancel();
      debounced("b");
      vi.advanceTimersByTime(90);

      expect(calls).toEqual(["b"]);
    });

    // Observed on 1.14.4 (Windows): `run` fires a pending call immediately,
    // returns the callback's value, and leaves no trailing call.
    it("runs a pending call immediately and returns its value", () => {
      const calls: string[] = [];
      const debounced = debounce(
        (value: string) => {
          calls.push(value);
          return `ran:${value}`;
        },
        80,
        true,
      );

      debounced("a");
      const result = debounced.run();
      vi.advanceTimersByTime(140);

      expect(result).toBe("ran:a");
      expect(calls).toEqual(["a"]);
    });

    // Observed on 1.14.4 (Windows): `run` with nothing pending does nothing and
    // returns undefined.
    it("does nothing from run with nothing pending", () => {
      const calls: string[] = [];
      const debounced = debounce(
        (value: string) => calls.push(value),
        80,
        true,
      );

      const result = debounced.run();
      vi.advanceTimersByTime(140);

      expect(result).toBeUndefined();
      expect(calls).toEqual([]);
    });

    // Observed on 1.14.4 (Windows): the timeout defaults to 0 when omitted.
    it("defaults the timeout to 0 when omitted", () => {
      const calls: string[] = [];
      const debounced = debounce((value: string) => calls.push(value));

      debounced("a");
      vi.advanceTimersByTime(1);

      expect(calls).toEqual(["a"]);
    });

    // Observed on 1.14.4 (Windows): the omitted `resetTimer` behaves like
    // `false`, so the first call's deadline stands.
    it("defaults resetTimer to false when omitted", () => {
      const calls: string[] = [];
      const debounced = debounce((value: string) => calls.push(value), 80);

      debounced("a");
      vi.advanceTimersByTime(30);
      debounced("b");
      vi.advanceTimersByTime(20);
      expect(calls).toEqual([]);

      vi.advanceTimersByTime(30);
      expect(calls).toEqual(["b"]);
    });
  });

  describe("requestUrl", () => {
    afterEach(() => {
      setRequestUrlHandler(null);
    });

    // Observed on Obsidian 1.14.4 desktop: a response with status 400 or above
    // rejects with an Error whose message is "Request failed, status <n>" and
    // whose own keys are exactly ["status", "headers"].
    it.each([403, 404, 500])("throws on status %i", async (status) => {
      setRequestUrlHandler(() => ({ status, headers: { "x-probe": "1" } }));

      const error: unknown = await requestUrl({
        url: `https://httpbin.org/status/${status}`,
      }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(`Request failed, status ${status}`);
      expect(Object.keys(error as object)).toEqual(["status", "headers"]);
      expect(error).toMatchObject({ status, headers: { "x-probe": "1" } });
    });

    // Observed on Obsidian 1.14.4 desktop: with `throw: false`, a 403 response
    // is returned instead of thrown.
    it("returns the response when throw is false", async () => {
      setRequestUrlHandler(() => ({ status: 403, text: "Forbidden" }));

      const response = await requestUrl({
        url: "https://httpbin.org/status/403",
        throw: false,
      });

      expect(response.status).toBe(403);
      expect(response.text).toBe("Forbidden");
    });

    it("returns responses below 400", async () => {
      setRequestUrlHandler(() => ({ status: 200, text: "ok" }));

      const response = await requestUrl({ url: "https://example.com/" });

      expect(response.status).toBe(200);
      expect(response.text).toBe("ok");
    });
  });

  describe("vault: hidden paths", () => {
    // Observed on Obsidian 1.14.4 desktop: `getAbstractFileByPath` returns
    // `null` for anything under a dot-prefixed folder (including `configDir`),
    // even when `adapter.exists` reports it on disk.
    it("leaves files and folders under a dot folder out of the vault index", async () => {
      const { vault } = new App();
      await vault.createFolder(".rss-meta");
      await vault.create(".rss-meta/data.json", "{}");

      expect(vault.getAbstractFileByPath(".rss-meta")).toBeNull();
      expect(vault.getAbstractFileByPath(".rss-meta/data.json")).toBeNull();
      expect(vault.getFiles().map((file) => file.path)).not.toContain(
        ".rss-meta/data.json",
      );
      expect(await vault.adapter.exists(".rss-meta")).toBe(true);
      expect(await vault.adapter.exists(".rss-meta/data.json")).toBe(true);
    });

    // Observed on Obsidian 1.14.4 desktop: `configDir` is a dot folder, so
    // the plugin's own folder is hidden from the vault index too.
    it("keeps the config folder, a dot folder, out of the vault index", async () => {
      const { vault } = new App();
      const pluginDir = `${vault.configDir}/plugins/rss-dashboard`;
      const manifestPath = `${pluginDir}/manifest.json`;
      await vault.adapter.mkdir(pluginDir);
      await vault.adapter.write(manifestPath, "{}");

      expect(vault.configDir.startsWith(".")).toBe(true);
      expect(vault.getAbstractFileByPath(manifestPath)).toBeNull();
      expect(await vault.adapter.exists(manifestPath)).toBe(true);
    });
  });

  describe("DOM helpers on a Document", () => {
    // Observed on Obsidian 1.14.4 desktop: `activeDocument.createDiv()` throws
    // `HierarchyRequestError` ("Only one element on document allowed"). The
    // Node helpers append the new element to their receiver, and the document
    // already has its <html> element. The stack trace shows createDiv going
    // through createEl; createSpan is the same Node helper (#409).
    it.each([
      ["createDiv", () => activeDocument.createDiv()],
      ["createSpan", () => activeDocument.createSpan()],
      ["createEl", () => activeDocument.createEl("p")],
    ])(
      "%s throws HierarchyRequestError on a document that has a root",
      (_name, create) => {
        expect(create).toThrow(
          expect.objectContaining({ name: "HierarchyRequestError" }),
        );
        expect(activeDocument.childElementCount).toBe(1);
      },
    );
  });

  describe("vault: existing paths and case", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): `createFolder` throws
    // `Folder already exists.` for an existing path and for a case variant.
    it("createFolder throws for an existing folder and its case variant", async () => {
      const { vault } = new App();
      await vault.createFolder("probe-folder");

      await expect(vault.createFolder("probe-folder")).rejects.toThrow(
        "Folder already exists.",
      );
      await expect(vault.createFolder("PROBE-Folder")).rejects.toThrow(
        "Folder already exists.",
      );
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `create` throws
    // `File already exists.` for an existing path and for a case variant.
    it("create throws for an existing file and its case variant", async () => {
      const { vault } = new App();
      await vault.create("probe.md", "");

      await expect(vault.create("probe.md", "")).rejects.toThrow(
        "File already exists.",
      );
      await expect(vault.create("PROBE.md", "")).rejects.toThrow(
        "File already exists.",
      );
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the vault index is
    // case-sensitive, but the file system is not, so a case variant has no
    // indexed entry while `adapter.exists` reports it on disk.
    it("looks paths up case-sensitively while the adapter sees case variants", async () => {
      const { vault } = new App();
      await vault.createFolder("probe-folder");

      expect(vault.getAbstractFileByPath("probe-folder")).not.toBeNull();
      expect(vault.getAbstractFileByPath("PROBE-Folder")).toBeNull();
      expect(await vault.adapter.exists("PROBE-Folder")).toBe(true);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `create` under a missing
    // parent folder throws Node's `ENOENT` error rather than creating it.
    it("create throws ENOENT when the parent folder is missing", async () => {
      const { vault } = new App();

      await expect(vault.create("probe-missing/x.md", "")).rejects.toThrow(
        /^ENOENT: no such file or directory, open '.*probe-missing\/x\.md'$/,
      );
    });

    // Not observed: Linux file systems are case-sensitive, so there a case
    // variant is a different path. The stub defaults to Windows and macOS
    // behavior; set `caseSensitiveFileSystem` to model Linux.
    it("treats case variants as different paths on a case-sensitive file system", async () => {
      const { vault } = new App();
      vault.caseSensitiveFileSystem = true;
      await vault.createFolder("probe-folder");

      expect(await vault.adapter.exists("PROBE-Folder")).toBe(false);
      await expect(vault.createFolder("PROBE-Folder")).resolves.toBeDefined();
    });
  });

  describe("vault adapter: file system model", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): `adapter.write` under a
    // missing parent folder throws Node's ENOENT error (with `code`) rather
    // than creating the folder.
    it("write throws ENOENT when the parent folder is missing", async () => {
      const { vault } = new App();

      const error: unknown = await vault.adapter
        .write("probe-missing/x.md", "")
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({ code: "ENOENT" });
      expect((error as Error).message).toMatch(
        /^ENOENT: no such file or directory, open '.*probe-missing\/x\.md'$/,
      );
      expect(await vault.adapter.exists("probe-missing")).toBe(false);
      expect(await vault.adapter.exists("probe-missing/x.md")).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `adapter.mkdir` creates
    // nested folders and resolves `undefined`; `exists` then reports them.
    it("mkdir creates nested folders", async () => {
      const { vault } = new App();

      await expect(vault.adapter.mkdir("probe/m1/m2")).resolves.toBeUndefined();

      expect(await vault.adapter.exists("probe")).toBe(true);
      expect(await vault.adapter.exists("probe/m1")).toBe(true);
      expect(await vault.adapter.exists("probe/m1/m2")).toBe(true);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `adapter.list` sees
    // folders made by `adapter.mkdir` and files written by `adapter.write`,
    // and returns the full vault paths of the direct children only.
    it("list returns the direct children the adapter created", async () => {
      const { vault } = new App();
      await vault.adapter.mkdir("probe/m1/m2");
      await vault.adapter.write("probe/w.md", "hello");

      expect(await vault.adapter.list("probe")).toEqual({
        folders: ["probe/m1"],
        files: ["probe/w.md"],
      });
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): after `adapter.write` of
    // a path outside dot folders, `exists` is true and the vault index
    // returns the file.
    it("indexes a file written through the adapter", async () => {
      const { vault } = new App();
      await vault.adapter.mkdir("probe");
      await vault.adapter.write("probe/w.md", "hello");

      expect(await vault.adapter.exists("probe/w.md")).toBe(true);
      expect(vault.getAbstractFileByPath("probe/w.md")).toMatchObject({
        path: "probe/w.md",
      });
      expect(await vault.adapter.read("probe/w.md")).toBe("hello");
    });
  });

  describe("Modal", () => {
    afterEach(() => {
      document.body.empty();
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `onOpen` runs with
    // `containerEl.isConnected === true`.
    it("runs onOpen with the container attached", () => {
      const modal = new Modal(new App());
      let connectedInOnOpen: boolean | null = null;
      modal.onOpen = () => {
        connectedInOnOpen = modal.containerEl.isConnected;
      };

      modal.open();

      expect(connectedInOnOpen).toBe(true);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `close()` detaches
    // `containerEl` first, then runs `onClose` (so `isConnected` is false
    // inside it), synchronously before `close()` returns.
    it("detaches the container before onClose, synchronously", () => {
      const modal = new Modal(new App());
      const log: string[] = [];
      modal.onClose = () => {
        log.push(`onClose connected=${modal.containerEl.isConnected}`);
      };
      modal.open();

      modal.close();
      log.push("close returned");

      expect(log).toEqual(["onClose connected=false", "close returned"]);
      expect(modal.containerEl.isConnected).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `scope` is a Scope,
    // `headerEl` has class `modal-header`, and `titleEl` is inside `headerEl`.
    it("has a scope and a header that holds the title", () => {
      const modal = new Modal(new App());
      // `headerEl` isn't in obsidian.d.ts (1.13.1).
      const { headerEl } = modal as Modal & { headerEl: HTMLElement };

      expect(modal.scope).toBeInstanceOf(Scope);
      expect(headerEl.className).toBe("modal-header");
      expect(modal.titleEl.parentElement).toBe(headerEl);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `modalEl`'s children
    // are, in order, the close button, the header, and the content. There
    // is no `.modal-close-button` element, and `containerEl`'s class is
    // `modal-container mod-dim`.
    it("builds the observed modal DOM", () => {
      const modal = new Modal(new App());

      expect(modal.containerEl.className).toBe("modal-container mod-dim");
      expect(
        Array.from(modal.modalEl.children).map((el) => el.className),
      ).toEqual([
        "modal-header-button mod-raised clickable-icon",
        "modal-header",
        "modal-content",
      ]);
      expect(modal.modalEl.children[1]).toBe(modal.titleEl.parentElement);
      expect(modal.modalEl.children[2]).toBe(modal.contentEl);
      expect(modal.containerEl.querySelector(".modal-close-button")).toBeNull();
    });

    // Not probed: clicking the close button closes the modal (standard
    // Obsidian behavior).
    it("closes when the close button is clicked", () => {
      const modal = new Modal(new App());
      let closed = false;
      modal.onClose = () => {
        closed = true;
      };
      modal.open();

      const closeButton = modal.modalEl.querySelector<HTMLElement>(
        ".modal-header-button",
      );
      closeButton?.click();

      expect(closed).toBe(true);
      expect(modal.containerEl.isConnected).toBe(false);
    });
  });

  describe("DOM helpers on elements", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): a `cls` array is joined
    // with spaces, so `cls: ["a", "b"]` gives className "a b".
    it("joins a cls array with spaces", () => {
      expect(createDiv({ cls: ["a", "b"] }).className).toBe("a b");
      expect(createDiv({ cls: "a b" }).className).toBe("a b");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): an `attr` value of null
    // leaves the attribute out; false, true and 0 become "false", "true" and
    // "0".
    it("skips null attr values and stringifies the rest", () => {
      const el = createDiv({
        attr: { x: null, y: "1", z: false, w: true, n: 0 },
      });

      expect(el.hasAttribute("x")).toBe(false);
      expect(el.getAttribute("y")).toBe("1");
      expect(el.getAttribute("z")).toBe("false");
      expect(el.getAttribute("w")).toBe("true");
      expect(el.getAttribute("n")).toBe("0");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `setAttr(k, null)`
    // removes the attribute.
    it("removes an attribute when setAttr gets null", () => {
      const el = createDiv();
      el.setAttr("k", "v");
      el.setAttr("k", null);

      expect(el.hasAttribute("k")).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): a DocumentFragment passed
    // to `setText` or as the `text` option inserts the fragment's nodes.
    it("inserts a DocumentFragment given to setText or the text option", () => {
      const el = createDiv();
      el.setText(createFragment((f) => f.createSpan({ text: "S" })));
      expect(el.innerHTML).toBe("<span>S</span>");

      const fromOption = createDiv({
        text: createFragment((f) => f.appendText("T")),
      });
      expect(fromOption.innerHTML).toBe("T");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `createEl(tag, opts, cb)`
    // calls `cb` with the new element.
    it("calls the createEl callback with the new element", () => {
      const host = createDiv();
      let received: HTMLElement | null = null;
      const el = host.createEl("p", { text: "X" }, (created) => {
        received = created;
      });

      expect(received).toBe(el);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `prepend: true` inserts
    // the new element as the receiver's first child.
    it("inserts the new element first with prepend", () => {
      const host = createDiv();
      host.createDiv({ cls: "first" });
      host.createDiv({ cls: "pre", prepend: true });

      expect([...host.children].map((c) => c.className)).toEqual([
        "pre",
        "first",
      ]);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `toggleClass(c)` without
    // a force argument removes the class, whether or not it was present. It
    // does not toggle.
    it("removes the class when toggleClass has no force argument", () => {
      const had = createDiv({ cls: "c" });
      const lacked = createDiv();
      const toggle = (el: HTMLElement): void =>
        (el.toggleClass as (cls: string) => void)("c");

      toggle(had);
      toggle(lacked);

      expect(had.className).toBe("");
      expect(lacked.className).toBe("");
    });

    // Not probed: the declared API (`toggleClass(classes, value)`). Production
    // always passes `value`, so this guards the stub's add and remove paths.
    it("adds or removes the class by the force argument", () => {
      const el = createDiv();
      el.toggleClass("c", true);
      expect(el.hasClass("c")).toBe(true);
      el.toggleClass("c", false);
      expect(el.hasClass("c")).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): elements have detach,
    // instanceOf, doc, win, show, hide, find, findAll, setCssProps and
    // setCssStyles.
    it("has the node and element helpers", () => {
      const host = createDiv();
      const first = host.createDiv({ cls: "first" });
      host.createDiv({ cls: "first" });

      expect(host.doc).toBe(document);
      expect(host.win).toBe(window);
      expect(host.instanceOf(HTMLDivElement)).toBe(true);
      expect(host.find(".first")).toBe(first);
      expect(host.findAll(".first")).toHaveLength(2);
      expect(typeof host.setCssStyles).toBe("function");

      first.detach();
      expect(first.parentNode).toBeNull();
      expect(host.findAll(".first")).toHaveLength(1);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `hide()` sets
    // style.display to "none" and `show()` sets it to "".
    it("hides and shows through style.display", () => {
      const el = createDiv();
      el.hide();
      expect(el.style.display).toBe("none");
      el.show();
      expect(el.style.display).toBe("");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows):
    // `setCssProps({ "--x": "1", color: "red" })` gives the style attribute
    // "--x: 1; color: red;".
    it("sets CSS properties, including custom properties, with setCssProps", () => {
      const el = createDiv();
      el.setCssProps({ "--x": "1", color: "red" });

      expect(el.style.getPropertyValue("--x")).toBe("1");
      expect(el.style.getPropertyValue("color")).toBe("red");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): createEl applies `type`
    // to input and button only, `value` to input and option only, and
    // `placeholder` to input only (not textarea, neither the property nor
    // the attribute). `title` applies to any element, and `href` to a link.
    it("applies createEl options by tag", () => {
      expect(createEl("input", { type: "checkbox" }).type).toBe("checkbox");
      expect(createEl("button", { type: "submit" }).type).toBe("submit");
      expect(createDiv({ type: "text" }).getAttribute("type")).toBeNull();

      expect(createEl("input", { value: "v" }).value).toBe("v");
      expect(createEl("option", { value: "o" }).value).toBe("o");
      expect(createDiv({ value: "v" }).getAttribute("value")).toBeNull();
      expect(
        createEl("select", { value: "s" }).getAttribute("value"),
      ).toBeNull();
      const textarea = createEl("textarea", { value: "t" });
      expect(textarea.value).toBe("");
      expect(textarea.getAttribute("value")).toBeNull();
      const button = createEl("button", { value: "b" });
      expect(button.value).toBe("");
      expect(button.getAttribute("value")).toBeNull();

      expect(createEl("input", { placeholder: "p" }).placeholder).toBe("p");
      const textareaWithPlaceholder = createEl("textarea", {
        placeholder: "p",
      });
      expect(textareaWithPlaceholder.placeholder).toBe("");
      expect(textareaWithPlaceholder.getAttribute("placeholder")).toBeNull();
      expect(
        createDiv({ placeholder: "p" }).getAttribute("placeholder"),
      ).toBeNull();

      expect(createEl("input", { title: "T" }).title).toBe("T");
      expect(createDiv({ title: "T" }).title).toBe("T");
      expect(
        createEl("a", { href: "https://example.com/" }).getAttribute("href"),
      ).toBe("https://example.com/");
      expect(
        createEl("img", { attr: { src: "x.png" } }).getAttribute("src"),
      ).toBe("x.png");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the global Window helpers
    // append to a `parent` option and stay detached without one. A Node
    // receiver ignores `parent` and appends to the receiver instead.
    it("appends a global helper to its parent option", () => {
      const host = createDiv();
      const child = createSpan({ parent: host });
      expect(host.children).toHaveLength(1);
      expect(child.parentElement).toBe(host);

      const fragment = createFragment();
      const inFragment = createSpan({ parent: fragment });
      expect(inFragment.parentNode).toBe(fragment);

      const receiver = createDiv();
      const other = createDiv();
      const receiverChild = receiver.createSpan({ parent: other });
      expect(receiverChild.parentElement).toBe(receiver);
      expect(other.children).toHaveLength(0);
    });
  });

  describe("setIcon", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): setIcon empties the
    // element and inserts one lucide `<svg class="svg-icon lucide-<name>">`
    // whose wrapper attributes are the same for every lucide icon.
    it("inserts the lucide svg for a known icon", () => {
      const el = createDiv();

      setIcon(el, "play");

      const svg = el.querySelector("svg.svg-icon.lucide-play");
      expect(svg).not.toBeNull();
      expect(el.children).toHaveLength(1);
      expect(el.firstElementChild).toBe(svg);
      expect(svg?.getAttribute("xmlns")).toBe("http://www.w3.org/2000/svg");
      expect(svg?.getAttribute("width")).toBe("24");
      expect(svg?.getAttribute("height")).toBe("24");
      expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg?.getAttribute("fill")).toBe("none");
      expect(svg?.getAttribute("stroke")).toBe("currentColor");
      expect(svg?.getAttribute("stroke-width")).toBe("2");
      expect(svg?.getAttribute("stroke-linecap")).toBe("round");
      expect(svg?.getAttribute("stroke-linejoin")).toBe("round");
      expect(svg?.getAttribute("class")).toBe("svg-icon lucide-play");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): some names resolve to a
    // different lucide id. "trash" renders `lucide-trash-2`; the requested name
    // never appears in the class.
    it("renders the lucide id an aliased name resolves to", () => {
      const el = createDiv();

      setIcon(el, "trash");

      expect(el.querySelector("svg.svg-icon.lucide-trash-2")).not.toBeNull();
      expect(el.querySelector("svg.lucide-trash")).toBeNull();
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): a few ids are not
    // lucide-prefixed. `setIcon(el, "link")` renders `svg-icon link`.
    it("renders a non-lucide id as observed", () => {
      const el = createDiv();

      setIcon(el, "link");

      expect(el.querySelector("svg")?.getAttribute("class")).toBe(
        "svg-icon link",
      );
    });

    // Observed on Obsidian 1.14.4 desktop (Windows), #1037: the default article
    // template buttons' ids resolve to lucide ids of the same name, and
    // `circle-check-big` draws the same two paths as `check-circle`.
    it("renders circle-check-big and eraser under their own names", () => {
      const check = createDiv();
      const eraser = createDiv();

      setIcon(check, "circle-check-big");
      setIcon(eraser, "eraser");

      expect(
        check.querySelector("svg.svg-icon.lucide-circle-check-big"),
      ).not.toBeNull();
      expect(eraser.querySelector("svg.svg-icon.lucide-eraser")).not.toBeNull();
      const legacy = createDiv();
      setIcon(legacy, "check-circle");
      expect(check.querySelector("svg")?.innerHTML).toBe(
        legacy.querySelector("svg")?.innerHTML,
      );
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): an unknown name empties
    // the element and inserts nothing (probed with an element that held text).
    it("leaves the element empty for an unknown name", () => {
      const el = createDiv({ text: "Old content" });

      setIcon(el, "definitely-not-an-icon");

      expect(el.innerHTML).toBe("");
      expect(el.childElementCount).toBe(0);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setIcon replaces the
    // element's existing content rather than appending a second icon.
    it("replaces existing content", () => {
      const el = createDiv({ text: "Old content" });

      setIcon(el, "play");
      setIcon(el, "rss");

      expect(el.childElementCount).toBe(1);
      expect(el.querySelector("svg.svg-icon.lucide-rss")).not.toBeNull();
      expect(el.querySelector("svg.svg-icon.lucide-play")).toBeNull();
    });
  });

  describe("Setting", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): a row builds
    // `setting-item` -> `setting-item-info` (`setting-item-name`,
    // `setting-item-description`) plus `setting-item-control`.
    it("builds the base row", () => {
      const row = new Setting(createDiv()).setName("Alpha").setDesc("Beta");

      expect(row.settingEl.className).toBe("setting-item");
      expect(row.nameEl.className).toBe("setting-item-name");
      expect(row.descEl.className).toBe("setting-item-description");
      expect(row.controlEl.className).toBe("setting-item-control");
      expect(row.nameEl.textContent).toBe("Alpha");
      expect(row.descEl.textContent).toBe("Beta");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setHeading adds
    // `setting-item-heading` and leaves the name, description and empty
    // control in place.
    it("marks a heading and keeps its name and description", () => {
      const row = new Setting(createDiv())
        .setName("Gamma")
        .setDesc("Delta")
        .setHeading();

      expect(row.settingEl.className).toBe("setting-item setting-item-heading");
      expect(row.nameEl.textContent).toBe("Gamma");
      expect(row.descEl.textContent).toBe("Delta");
      expect(row.controlEl.childElementCount).toBe(0);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setClass splits on spaces
    // and adds every non-empty class.
    it("adds every space-separated class", () => {
      const row = new Setting(createDiv())
        .setClass("alpha beta")
        .setClass("gamma");

      expect(row.settingEl.className).toBe("setting-item alpha beta gamma");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the tooltip is the name
    // element's aria-label, not the row's, description's or control's.
    it("puts the tooltip on the name element", () => {
      const row = new Setting(createDiv()).setTooltip("Tip");

      expect(row.nameEl.getAttribute("aria-label")).toBe("Tip");
      expect(row.settingEl.getAttribute("aria-label")).toBeNull();
      expect(row.descEl.getAttribute("aria-label")).toBeNull();
      expect(row.controlEl.getAttribute("aria-label")).toBeNull();
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setDisabled toggles
    // `is-disabled` on the row. It also forwards the flag to the row's
    // components; that half is pinned by the tests below.
    it("toggles is-disabled on the row", () => {
      const row = new Setting(createDiv());

      row.setDisabled(true);
      expect(row.settingEl.className).toBe("setting-item is-disabled");

      row.setDisabled(false);
      expect(row.settingEl.className).toBe("setting-item");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): addToggle also marks the
    // row with `mod-toggle`.
    it("marks a row that holds a toggle", () => {
      const row = new Setting(createDiv()).addToggle((toggle) =>
        toggle.setValue(false),
      );

      expect(row.settingEl.className).toBe("setting-item mod-toggle");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): addButton builds a
    // `<button>`; `setWarning()` is `setDestructive().setCta()`, so it adds
    // `mod-destructive mod-cta` and never `mod-warning`. `setWarning` is
    // deprecated in the API types, so the contract names the member it pins.
    it("treats setWarning as destructive plus CTA", () => {
      const row = new Setting(createDiv()).addButton((button) =>
        (button as unknown as { setWarning(): unknown }).setWarning(),
      );
      const buttonEl = row.controlEl.querySelector("button");

      expect(buttonEl?.className).toBe("mod-destructive mod-cta");
      expect(buttonEl?.classList.contains("mod-warning")).toBe(false);
    });

    // Observed in the Obsidian 1.14.4 and 1.8.7 app bundles: addSearch builds
    // `div.search-input-container` with an `input[type=search]` and a
    // sibling `div.search-input-clear-button`. app.css draws the button's
    // icon, so the button holds no svg.
    it("builds a search input with a sibling clear button", () => {
      let search: SearchComponent | undefined;
      const row = new Setting(createDiv()).addSearch((component) => {
        search = component;
      });
      const container = row.controlEl.querySelector(".search-input-container");
      const input = container?.querySelector("input");
      const clear = container?.querySelector(".search-input-clear-button");

      expect(container?.parentElement).toBe(row.controlEl);
      expect(input?.type).toBe("search");
      expect(input?.getAttribute("enterkeyhint")).toBe("search");
      expect(clear?.tagName).toBe("DIV");
      expect(clear?.previousElementSibling).toBe(input);
      expect(clear?.querySelector("svg")).toBeNull();
      expect(search?.clearButtonEl).toBe(clear);
      expect(search?.inputEl).toBe(input);
    });

    // Observed in the Obsidian 1.14.4 and 1.8.7 app bundles: the clear button
    // cancels mousedown, and a click empties the input, runs the change
    // handler with "", and focuses the input.
    it("clears the search input and reports the empty value", () => {
      const changes: string[] = [];
      const host = activeDocument.body.createDiv();
      const row = new Setting(host).addSearch((component) =>
        component.setValue("rss").onChange((value) => changes.push(value)),
      );
      const input = row.controlEl.querySelector("input");
      const clear = row.controlEl.querySelector(".search-input-clear-button");
      const mousedown = new MouseEvent("mousedown", { cancelable: true });

      clear?.dispatchEvent(mousedown);
      (clear as HTMLElement | null)?.click();

      expect(mousedown.defaultPrevented).toBe(true);
      expect(input?.value).toBe("");
      expect(changes).toEqual([""]);
      expect(activeDocument.activeElement).toBe(input);
      host.remove();
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): addExtraButton builds a
    // `div.clickable-icon.extra-setting-button[tabindex=0]` holding a
    // `lucide-settings` icon until setIcon replaces it.
    it("builds an extra button as a clickable icon div", () => {
      const row = new Setting(createDiv()).addExtraButton(() => {});
      const extra = row.controlEl.querySelector(".extra-setting-button");

      expect(extra?.tagName).toBe("DIV");
      expect(extra?.className).toBe("clickable-icon extra-setting-button");
      expect(extra?.getAttribute("tabindex")).toBe("0");
      expect(extra?.querySelector("svg")?.getAttribute("class")).toContain(
        "lucide-settings",
      );
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setIcon writes the svg
    // into the extra button and setTooltip writes its aria-label.
    it("writes the icon and tooltip into the extra button", () => {
      const row = new Setting(createDiv()).addExtraButton((button) =>
        button.setIcon("trash").setTooltip("Delete"),
      );
      const extra = row.controlEl.querySelector(".extra-setting-button");

      expect(extra?.getAttribute("aria-label")).toBe("Delete");
      expect(extra?.querySelector("svg")?.getAttribute("class")).toContain(
        "lucide-trash-2",
      );
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): a toggle is a
    // `label.checkbox-container[tabindex=0]` wrapping an
    // `input[type=checkbox][tabindex=-1]`; setValue toggles `is-enabled` on the
    // label and leaves the inner input's `checked` unset, and getValue returns
    // the value that was set.
    it("builds a toggle as a label around the checkbox input", () => {
      let value: boolean | null = null;
      const row = new Setting(createDiv()).addToggle((toggle) => {
        toggle.setValue(true);
        value = toggle.getValue();
      });
      const label = row.controlEl.querySelector(".checkbox-container");
      const input = row.controlEl.querySelector('input[type="checkbox"]');

      expect(label?.tagName).toBe("LABEL");
      expect(label?.getAttribute("tabindex")).toBe("0");
      expect(label?.classList.contains("is-enabled")).toBe(true);
      expect(input?.getAttribute("tabindex")).toBe("-1");
      expect((input as HTMLInputElement | null)?.checked).toBe(false);
      expect(value).toBe(true);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setDisabled toggles
    // `is-disabled` on the toggle label.
    it("marks the toggle label disabled", () => {
      const row = new Setting(createDiv()).addToggle((toggle) =>
        toggle.setValue(true),
      );
      const label = row.controlEl.querySelector(".checkbox-container");

      row.setDisabled(true);
      expect(label?.classList.contains("is-disabled")).toBe(true);

      row.setDisabled(false);
      expect(label?.classList.contains("is-disabled")).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): addSlider builds a
    // `span.slider-value` before an
    // `input.slider[type=range][data-ignore-swipe=true]`.
    it("puts the slider value span before the range input", () => {
      const row = new Setting(createDiv()).addSlider((slider) => {
        slider.setLimits(0, 100, 1).setValue(25);
        if (requireApiVersion("1.13.0")) {
          slider.setDisplayFormat((value) => `${value} MiB`);
        }
      });
      const valueEl = row.controlEl.querySelector(".slider-value");
      const sliderEl = row.controlEl.querySelector(
        "input.slider",
      ) as HTMLInputElement;

      expect(valueEl?.tagName).toBe("SPAN");
      expect(valueEl?.textContent).toBe("25 MiB");
      expect(row.controlEl.firstElementChild).toBe(valueEl);
      expect(sliderEl.type).toBe("range");
      expect(sliderEl.getAttribute("data-ignore-swipe")).toBe("true");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the slider's getValue
    // reads `valueAsNumber`, and setValue fires onChange only on a real change.
    it("reads valueAsNumber and fires onChange only on a real change", () => {
      const calls: number[] = [];
      let setValue!: (value: number) => unknown;
      let getValue!: () => number;
      const row = new Setting(createDiv()).addSlider((slider) => {
        setValue = (value) => slider.setValue(value);
        getValue = () => slider.getValue();
        slider.setLimits(0, 10, 1).setValue(5);
        slider.onChange((value) => calls.push(value));
      });

      setValue(7);
      setValue(7);

      expect(calls).toEqual([7]);
      expect(getValue()).toBe(7);

      const sliderEl = row.controlEl.querySelector(
        "input.slider",
      ) as HTMLInputElement;
      sliderEl.value = "3";
      expect(getValue()).toBe(3);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setLimits refreshes the
    // `slider-value` display.
    it("refreshes the slider value display on setLimits", () => {
      let setLimits!: (min: number, max: number, step: number) => unknown;
      const row = new Setting(createDiv()).addSlider((slider) => {
        setLimits = (min, max, step) => slider.setLimits(min, max, step);
        if (requireApiVersion("1.13.0")) {
          slider.setDisplayFormat((value) => `${value}%`);
        }
        slider.setLimits(0, 10, 1).setValue(3);
      });
      const valueEl = row.controlEl.querySelector(".slider-value");
      expect(valueEl?.textContent).toBe("3%");

      if (valueEl) valueEl.textContent = "";
      setLimits(0, 10, 1);
      expect(valueEl?.textContent).toBe("3%");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setDisabled forwards to
    // each component already added — the button, text, dropdown, slider and
    // color picker get their `disabled` property, the toggle label and extra
    // button get `is-disabled`, and the extra button loses its `tabindex`.
    it("forwards setDisabled to the components already added", () => {
      const row = new Setting(createDiv());
      row.addButton((button) => button.setButtonText("Go"));
      row.addText((text) => text.setValue("v"));
      row.addDropdown((dropdown) => dropdown.addOption("a", "A"));
      row.addToggle((toggle) => toggle.setValue(true));
      row.addExtraButton((button) => button.setIcon("x"));
      row.addSlider((slider) => slider.setValue(5));
      row.addColorPicker((color) => color.setValue("#ffffff"));

      row.setDisabled(true);

      expect(row.settingEl.classList.contains("is-disabled")).toBe(true);
      expect(
        (row.controlEl.querySelector("button") as HTMLButtonElement).disabled,
      ).toBe(true);
      expect(
        (row.controlEl.querySelector('input[type="text"]') as HTMLInputElement)
          .disabled,
      ).toBe(true);
      expect(
        (row.controlEl.querySelector("select") as HTMLSelectElement).disabled,
      ).toBe(true);
      expect(
        (row.controlEl.querySelector('input[type="range"]') as HTMLInputElement)
          .disabled,
      ).toBe(true);
      expect(
        (row.controlEl.querySelector('input[type="color"]') as HTMLInputElement)
          .disabled,
      ).toBe(true);
      expect(
        row.controlEl
          .querySelector(".checkbox-container")
          ?.classList.contains("is-disabled"),
      ).toBe(true);
      const extra = row.controlEl.querySelector(".extra-setting-button");
      expect(extra?.classList.contains("is-disabled")).toBe(true);
      expect(extra?.getAttribute("tabindex")).toBeNull();
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setDisabled only reaches
    // the components already added, so calling it before the add* calls leaves
    // them interactive while the row still carries `is-disabled`.
    it("leaves components added after setDisabled untouched", () => {
      const row = new Setting(createDiv()).setDisabled(true);
      row.addButton((button) => button.setButtonText("Go"));

      expect(row.settingEl.classList.contains("is-disabled")).toBe(true);
      expect(
        (row.controlEl.querySelector("button") as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setDisabled(false) clears
    // the row state and re-enables the components already added.
    it("re-enables the components already added", () => {
      const row = new Setting(createDiv());
      row.addButton((button) => button.setButtonText("Go"));
      row.setDisabled(true);
      row.setDisabled(false);

      expect(row.settingEl.classList.contains("is-disabled")).toBe(false);
      expect(
        (row.controlEl.querySelector("button") as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the color picker exposes
    // its element as `colorPickerEl`. `obsidian.d.ts` declares neither
    // `colorPickerEl` nor `inputEl`, so this contract is the only guard on the
    // name. setDisabled writes `colorPickerEl.disabled`.
    it("names the color picker element colorPickerEl", () => {
      type ObservedColor = {
        colorPickerEl: HTMLInputElement;
        inputEl?: unknown;
      };
      let color!: ObservedColor;
      const row = new Setting(createDiv()).addColorPicker((component) => {
        color = component as unknown as ObservedColor;
      });

      expect(color.colorPickerEl).toBe(
        row.controlEl.querySelector('input[type="color"]'),
      );
      expect(color.colorPickerEl.type).toBe("color");
      // The runtime has no `inputEl` member; keep the stub from resurrecting it.
      expect(color.inputEl).toBeUndefined();

      row.setDisabled(true);
      expect(color.colorPickerEl.disabled).toBe(true);
    });
  });

  describe("Menu", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): a fresh item has
    // `checked: null` and `disabled: false` as own readable properties.
    it("starts a menu item unchecked and enabled", () => {
      const menu = new Menu();
      menu.addItem((item) => item.setTitle("Alpha"));

      expect(Menu.lastItems).toHaveLength(1);
      expect(Menu.lastItems[0].checked).toBeNull();
      expect(Menu.lastItems[0].disabled).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setChecked writes the
    // flag (true/false/null) and returns the item, so it chains.
    it("stores the checked state and returns the item", () => {
      const menu = new Menu();
      let item!: MenuItem;
      menu.addItem((created) => {
        item = created;
      });

      expect(item.setChecked(true)).toBe(item);
      expect(Menu.lastItems[0].checked).toBe(true);

      item.setChecked(null);
      expect(Menu.lastItems[0].checked).toBeNull();

      item.setChecked(false);
      expect(Menu.lastItems[0].checked).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): setDisabled writes the
    // flag and returns the item.
    it("stores the disabled state and returns the item", () => {
      const menu = new Menu();
      let item!: MenuItem;
      menu.addItem((created) => {
        item = created;
      });

      expect(item.setDisabled(true)).toBe(item);
      expect(Menu.lastItems[0].disabled).toBe(true);

      item.setDisabled(false);
      expect(Menu.lastItems[0].disabled).toBe(false);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): addItem collects each item
    // in call order and addSeparator adds none.
    it("collects items and ignores separators", () => {
      const menu = new Menu();
      menu.addItem((item) => item.setTitle("Alpha"));
      menu.addSeparator();
      menu.addItem((item) => item.setTitle("Beta"));

      expect(Menu.lastItems.map((item) => item.title)).toEqual([
        "Alpha",
        "Beta",
      ]);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): hide returns the menu.
    it("returns the menu from hide", () => {
      const menu = new Menu();

      expect(menu.hide()).toBe(menu);
    });
  });

  describe("moment", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): the global `moment`
    // formats a Date in local time. The date below is built from local
    // components, so these expectations hold in any machine time zone.
    const local = (): Date => new Date(2026, 9, 11, 13, 5, 7, 123);
    const format = (fmt: string, date: Date = local()): string =>
      callMoment(date).format(fmt);

    it("formats the observed date and time tokens", () => {
      expect(format("YYYY-MM-DD HH:mm:ss.SSS")).toBe("2026-10-11 13:05:07.123");
      expect(format("ddd MMM Do YYYY h:mm A")).toBe(
        "Sun Oct 11th 2026 1:05 PM",
      );
      expect(format("dd d")).toBe("Su 0");
      expect(format("HH H hh h mm m ss s")).toBe("13 13 01 1 05 5 07 7");
      expect(format("M MM MMM MMMM")).toBe("10 10 Oct October");
      expect(format("D DD")).toBe("11 11");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): S/SS/SSS are the
    // fractional seconds, and Mo is the ordinal month.
    it("formats the fractional-second and ordinal tokens", () => {
      expect(format("S SS SSS")).toBe("1 12 123");
      expect(format("Mo")).toBe("10th");
      expect(format("Mo", new Date(2026, 0, 5))).toBe("1st");
      expect(format("Mo", new Date(2026, 11, 5))).toBe("12th");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): Q is the quarter.
    it("formats the quarter token", () => {
      expect(format("Q", new Date(2026, 0, 5))).toBe("1");
      expect(format("Q", new Date(2026, 6, 5))).toBe("3");
      expect(format("Q", new Date(2026, 9, 5))).toBe("4");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): X is Unix seconds and x
    // is Unix milliseconds, both for the date's absolute instant.
    it("formats the Unix timestamp tokens", () => {
      const utc = new Date("2026-10-11T13:05:07.123Z");

      expect(format("X", utc)).toBe("1791723907");
      expect(format("x", utc)).toBe("1791723907123");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the localized formats in
    // moment's `en` locale. Only `en` is modeled; another locale is a
    // documented gap in obsidian-console-probes.md.
    it("formats the observed localized en formats", () => {
      expect(format("L")).toBe("10/11/2026");
      expect(format("LL")).toBe("October 11, 2026");
      expect(format("LLL")).toBe("October 11, 2026 1:05 PM");
      expect(format("LLLL")).toBe("Sunday, October 11, 2026 1:05 PM");
      expect(format("LT")).toBe("1:05 PM");
      expect(format("LTS")).toBe("1:05:07 PM");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `[text]` is a literal,
    // `[[`/`]]` escape a bracket, and a letter moment does not know passes
    // through unchanged.
    it("renders literal text in brackets", () => {
      expect(format("[Published] YYYY-MM-DD")).toBe("Published 2026-10-11");
      expect(format("[[x]]")).toBe("[x]");
      expect(format("h:mm A [on] dddd")).toBe("1:05 PM on Sunday");
    });
  });

  describe("MarkdownRenderer", () => {
    /** Renders `markdown` into a fresh detached host and returns the host. */
    const renderMarkdown = async (markdown: string): Promise<HTMLElement> => {
      const host = createDiv();
      const component = new Component();
      await MarkdownRenderer.render(new App(), markdown, host, "", component);
      return host;
    };

    // Observed on Obsidian 1.14.4 desktop (Windows): inline math `$x^2$`
    // renders a `span.math.math-inline` wrapping an `mjx-container`, and
    // display math `$$…$$` renders a `div.math.math-block` wrapping one. The
    // reader's math path (`src/utils/math-rendering.ts`) reads back exactly
    // those two selectors (obsidian-console-probes.md, "MarkdownRenderer").
    it("wraps inline math in a math span around an mjx-container", async () => {
      const host = await renderMarkdown("$x^2$");

      const math = host.querySelector("span.math.math-inline");
      expect(math).not.toBeNull();
      expect(math?.querySelector("mjx-container")).not.toBeNull();
    });

    it("wraps display math in a math-block div around an mjx-container", async () => {
      const host = await renderMarkdown("$$E=mc^2$$");

      const math = host.querySelector("div.math.math-block");
      expect(math).not.toBeNull();
      expect(math?.querySelector("mjx-container")).not.toBeNull();
    });

    // Stub divergence: real 1.14.4 renders through MathJax 4 CHTML, so the
    // wrapper also carries `is-loaded`, the `mjx-container` carries
    // `class="MathJax" jax="CHTML"` (and `display="true"` for display math)
    // and wraps an `mjx-math data-latex` element. The stub stops at the bare
    // `mjx-container` holding the LaTeX text, which is all the reader reads
    // back. Pinned so a future MathJax-4 alignment changes this deliberately.
    it("models the math DOM as a bare mjx-container holding the LaTeX", async () => {
      const host = await renderMarkdown("$x^2$");

      const math = host.querySelector(".math.math-inline");
      expect(math?.className).toBe("math math-inline");
      expect(math?.querySelector("mjx-container")?.textContent).toBe("x^2");
    });

    // Stub subset, not fully observed: real 1.14.4 adds `data-heading` and
    // `dir` to headings and renders inline `**bold**`/`code` as
    // `<strong>`/`<code>`. The stub's simple renderer covers the headings,
    // lists and paragraphs the plugin's own components read; pinned so its
    // growth is deliberate.
    it("renders the simple-markdown subset", async () => {
      const host = await renderMarkdown("# H\n\n- a\n\ntext");

      expect(host.querySelector("h1")?.textContent).toBe("H");
      expect(host.querySelector("ul > li")?.textContent).toBe("a");
      expect(host.querySelector("p")?.textContent).toBe("text");
    });
  });

  describe("Platform", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): `isDesktop` and
    // `isDesktopApp` are true and the mobile flags are all false
    // (obsidian-console-probes.md, "version and Platform").
    it("reports the desktop flags and no mobile flags", () => {
      expect(Platform.isDesktop).toBe(true);
      expect(Platform.isDesktopApp).toBe(true);
      expect(Platform.isMobile).toBe(false);
      expect(Platform.isMobileApp).toBe(false);
      expect(Platform.isIosApp).toBe(false);
      expect(Platform.isAndroidApp).toBe(false);
      expect(Platform.isPhone).toBe(false);
      expect(Platform.isTablet).toBe(false);
      expect(Platform.isSafari).toBe(false);
    });

    // Stub divergence: observed on Obsidian 1.14.4 desktop (Windows), the
    // host OS flag (`isWin`) is true and `resourcePathPrefix` is a per-install
    // `app://<hash>/`. The stub pins the OS flags false and the prefix to
    // "app://local/" so no test depends on the machine.
    it("pins the OS flags and resource prefix machine-independently", () => {
      expect(Platform.isMacOS).toBe(false);
      expect(Platform.isWin).toBe(false);
      expect(Platform.isLinux).toBe(false);
      expect(Platform.resourcePathPrefix).toBe("app://local/");
    });
  });

  describe("Notice", () => {
    /** The runtime members the API typings (1.13.1) don't declare. */
    type ObservedNotice = {
      timerId: number | null;
      buttonContainerEl: HTMLElement;
      win: Window;
      containerEl: HTMLElement;
      noticeEl: HTMLElement;
      messageEl: HTMLElement;
      setMessage(message: string | DocumentFragment): ObservedNotice;
      setAutoHide(autoHide: boolean): ObservedNotice;
      addButton(cb: (button: ButtonComponent) => unknown): ObservedNotice;
      hide(): void;
    };

    // Observed on Obsidian 1.14.4 desktop (Windows): a new `Notice` has those
    // own keys in order, and `noticeEl` has class `notice-message` and holds
    // the message (obsidian-console-probes.md, "Notice").
    it("builds the observed instance shape", () => {
      const notice = new Notice("Hello", 0) as unknown as ObservedNotice;

      expect(Object.keys(notice)).toEqual([
        "timerId",
        "buttonContainerEl",
        "win",
        "containerEl",
        "noticeEl",
        "messageEl",
      ]);
      expect(notice.noticeEl.className).toBe("notice-message");
      expect(notice.noticeEl.textContent).toBe("Hello");
      expect(notice.containerEl.contains(notice.noticeEl)).toBe(true);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the prototype has
    // `setMessage`, `setAutoHide`, `addButton` and `hide`. `setMessage` is
    // documented in obsidian.d.ts to replace the message.
    it("exposes the observed methods", () => {
      const notice = new Notice("Hello", 0) as unknown as ObservedNotice;
      let received: ButtonComponent | null = null;

      expect(typeof notice.setMessage).toBe("function");
      expect(typeof notice.setAutoHide).toBe("function");
      expect(typeof notice.addButton).toBe("function");
      expect(typeof notice.hide).toBe("function");

      expect(notice.setMessage("Changed")).toBe(notice);
      expect(notice.noticeEl.textContent).toBe("Changed");

      expect(notice.setAutoHide(true)).toBe(notice);

      expect(
        notice.addButton((button) => {
          received = button;
        }),
      ).toBe(notice);
      expect(received).not.toBeNull();
      expect(notice.buttonContainerEl.querySelector("button")).not.toBeNull();
    });
  });

  describe("Scope", () => {
    /** The handler shape the stub builds; `func` is runtime-only. */
    type ObservedHandler = {
      scope: Scope;
      modifiers: unknown;
      key: string | null;
      func: unknown;
    };

    // Observed on Obsidian 1.14.4 desktop (Windows): `register` returns a
    // handler whose own keys are `scope`, `modifiers`, `key` and `func`
    // (obsidian-console-probes.md, "Scope").
    it("returns a handler with the observed own keys", () => {
      const scope = new Scope();
      const func = (): boolean => true;

      const handler = scope.register(
        ["Mod", "Shift"],
        "a",
        func,
      ) as unknown as ObservedHandler;

      expect(Object.keys(handler)).toEqual([
        "scope",
        "modifiers",
        "key",
        "func",
      ]);
      expect(handler.scope).toBe(scope);
      expect(handler.key).toBe("a");
      expect(handler.func).toBe(func);
    });

    // Stub divergence: real 1.14.4 stores `modifiers` as a comma-joined string
    // with `Mod` resolved to the platform key (["Mod", "Shift"] -> "Ctrl,Shift"
    // on Windows, ["Ctrl", "Alt"] -> "Alt,Ctrl", null -> null, [] -> ""). The
    // stub keeps the raw array the hotkey tests inspect; the string form is not
    // modeled (#431).
    it("keeps the raw modifiers array the tests inspect", () => {
      const scope = new Scope();
      const modifiersOf = (handler: unknown): unknown =>
        (handler as ObservedHandler).modifiers;

      expect(
        modifiersOf(scope.register(["Mod", "Shift"], "a", () => true)),
      ).toEqual(["Mod", "Shift"]);
      expect(modifiersOf(scope.register(null, "b", () => true))).toBeNull();
      expect(modifiersOf(scope.register([], "c", () => true))).toEqual([]);
    });

    // Stub tooling, not observed: real `Scope` has no `handlers` property; the
    // stub keeps one so tests can find and dispatch registered handlers.
    it("tracks handlers for tests and removes them on unregister", () => {
      const scope = new Scope();
      const handlersOf = (): unknown[] =>
        (scope as unknown as { handlers: unknown[] }).handlers;
      const handler = scope.register(["Mod"], "a", () => true);

      expect(handlersOf()).toContain(handler);
      scope.unregister(handler);
      expect(handlersOf()).not.toContain(handler);
    });
  });

  describe("AbstractInputSuggest", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows) with
    // `probes/abstract-input-suggest.repl` (#1376): the real class extends
    // PopoverSuggest and folds its members into one surface a consumer
    // subclasses. The stub models what the probe saw; the divergences are
    // listed here and in obsidian-console-probes.md:
    //
    // - Reposition geometry is not modeled: `reposition` and `autoReposition`
    //   exist but do nothing, so the container has no `left`/`top` style.
    // - `PageUp`/`PageDown` are not registered on the scope.
    // - Scope modifiers stay an array (the real scope joins them into a
    //   string), and the scope has no parent (the real one's is `app.scope`).
    // - The real `setValue`/`getValue` use `innerText` on a contenteditable
    //   div; jsdom has no `innerText`, so the stub uses `textContent`.
    // - jsdom has no layout, so "input is shown" means connected with no
    //   `display: none` on it or an ancestor.
    // - `onInputFocus` defers the first query on a touch device without a
    //   keyboard; the stub always runs it at once (not probed: desktop only).
    // - The real popover closes itself within about 500 ms once its input
    //   leaves the document; the stub does not poll.
    type KeyHandler = {
      key: string | null;
      modifiers: string[] | null;
      func: (evt: KeyboardEvent, ctx: unknown) => unknown;
    };
    type SuggestInternals = {
      textInputEl: HTMLInputElement | HTMLDivElement;
      suggestEl: HTMLDivElement;
      suggestInnerEl: HTMLDivElement;
      isOpen: boolean;
      limit: number;
      scope: { handlers: KeyHandler[] };
      onInputChange(): void;
      onInputFocus(): void;
      showSuggestions(values: string[]): void;
      reposition(rect?: unknown): void;
      autoReposition(): void;
    };

    // Rows and open/close/query calls, in order, for a suggest over a text
    // input. `produce` decides what `getSuggestions` returns.
    class RecordingSuggest extends AbstractInputSuggest<string> {
      readonly calls: unknown[][] = [];
      produce: (query: string) => string[] | Promise<string[]> = (query) =>
        ["alpha", "beta", "gamma"].filter((value) => value.includes(query));

      protected getSuggestions(query: string): string[] | Promise<string[]> {
        this.calls.push(["getSuggestions", query]);
        return this.produce(query);
      }
      renderSuggestion(value: string, el: HTMLElement): void {
        this.calls.push(["renderSuggestion", value, el.className]);
        el.setText(value);
      }
      open(): void {
        this.calls.push(["open"]);
        super.open();
      }
      close(): void {
        this.calls.push(["close"]);
        super.close();
      }
    }

    const internals = (suggest: object): SuggestInternals =>
      suggest as unknown as SuggestInternals;
    const addInput = (): HTMLInputElement => {
      const input = createEl("input", { type: "text" });
      document.body.appendChild(input);
      return input;
    };
    const makeSuggest = (): {
      suggest: RecordingSuggest;
      input: HTMLInputElement;
    } => {
      const input = addInput();
      return { suggest: new RecordingSuggest(new App(), input), input };
    };
    // Row texts, with a trailing `*` on the selected one.
    const rows = (suggest: object): string[] =>
      Array.from(
        internals(suggest).suggestEl.querySelectorAll(".suggestion-item"),
      ).map(
        (row) =>
          (row.textContent ?? "") +
          (row.classList.contains("is-selected") ? "*" : ""),
      );
    const typeInto = (input: HTMLInputElement, value: string): void => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const pressKey = (
      suggest: object,
      key: string,
      modifiers: string[] = [],
    ): unknown => {
      const handler = internals(suggest).scope.handlers.find(
        (h) =>
          h.key === key &&
          JSON.stringify(h.modifiers) === JSON.stringify(modifiers),
      );
      return handler?.func(new KeyboardEvent("keydown", { key }), {});
    };
    const flushPromises = (): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

    afterEach(() => {
      document.body.replaceChildren();
    });

    it("has the probed prototype and leaves the two abstract members to the subclass", () => {
      const proto = AbstractInputSuggest.prototype as unknown as Record<
        string,
        unknown
      >;

      for (const name of [
        "showSuggestions",
        "setValue",
        "getValue",
        "onInputFocus",
        "onInputChange",
        "selectSuggestion",
        "onSelect",
        "close",
        "reposition",
        "open",
      ]) {
        expect(typeof proto[name], name).toBe("function");
      }
      // Abstract: the real prototype has neither.
      expect("getSuggestions" in proto).toBe(false);
      expect("renderSuggestion" in proto).toBe(false);
    });

    it("keeps its input as textInputEl, starts closed, and limits rows to 100", () => {
      const { suggest, input } = makeSuggest();
      const inner = internals(suggest);

      expect(inner.textInputEl).toBe(input);
      expect("inputEl" in suggest).toBe(false);
      expect(inner.isOpen).toBe(false);
      expect(inner.limit).toBe(100);
      expect(inner.suggestEl.className).toBe("suggestion-container");
      expect(inner.suggestEl.firstElementChild).toBe(inner.suggestInnerEl);
      expect(inner.suggestInnerEl.className).toBe("suggestion");
      expect(inner.suggestEl.isConnected).toBe(false);
      expect(suggest.calls).toEqual([]);
    });

    it("registers the navigation keys on its scope", () => {
      const { suggest } = makeSuggest();

      const keys = internals(suggest).scope.handlers.map((h) => [
        ...(h.modifiers ?? []),
        h.key,
      ]);

      expect(keys).toEqual(
        expect.arrayContaining([
          ["ArrowUp"],
          ["ArrowDown"],
          ["Home"],
          ["End"],
          ["Ctrl", "P"],
          ["Ctrl", "N"],
          ["Enter"],
          ["Escape"],
        ]),
      );
    });

    it("writes and reads the input with setValue and getValue, firing no events", () => {
      const { suggest, input } = makeSuggest();
      const events: string[] = [];
      input.addEventListener("input", () => events.push("input"));
      input.addEventListener("change", () => events.push("change"));

      expect(suggest.setValue("be")).toBeUndefined();

      expect(input.value).toBe("be");
      expect(suggest.getValue()).toBe("be");
      input.value = "gam";
      expect(suggest.getValue()).toBe("gam");
      expect(events).toEqual([]);
      expect(suggest.calls).toEqual([]);
      expect(internals(suggest).isOpen).toBe(false);
    });

    it("queries, renders every row, then opens when the input gains focus", () => {
      const { suggest, input } = makeSuggest();
      suggest.setValue("");

      input.focus();

      expect(suggest.calls).toEqual([
        ["getSuggestions", ""],
        ["renderSuggestion", "alpha", "suggestion-item"],
        ["renderSuggestion", "beta", "suggestion-item"],
        ["renderSuggestion", "gamma", "suggestion-item"],
        ["open"],
      ]);
      expect(internals(suggest).isOpen).toBe(true);
    });

    it("builds .suggestion-container > .suggestion > .suggestion-item in the body, first row selected", () => {
      const { suggest, input } = makeSuggest();

      input.focus();

      const container = document.querySelector(".suggestion-container");
      expect(container).toBe(internals(suggest).suggestEl);
      expect(container?.parentElement).toBe(document.body);
      expect(container?.firstElementChild?.className).toBe("suggestion");
      expect(
        Array.from(
          container?.querySelectorAll(".suggestion > .suggestion-item") ?? [],
        ).map((row) => row.className),
      ).toEqual([
        "suggestion-item is-selected",
        "suggestion-item",
        "suggestion-item",
      ]);
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
    });

    it("re-queries on each input event while focused, rendering within the dispatch", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      suggest.calls.length = 0;

      typeInto(input, "bet");

      expect(suggest.calls).toEqual([
        ["getSuggestions", "bet"],
        ["renderSuggestion", "beta", "suggestion-item"],
        ["open"],
      ]);
      expect(rows(suggest)).toEqual(["beta*"]);
    });

    it("ignores an input event while the input is not the active element", () => {
      const { suggest, input } = makeSuggest();

      typeInto(input, "gam");

      expect(suggest.calls).toEqual([]);
      expect(internals(suggest).isOpen).toBe(false);
    });

    it("does not reopen on a click once closed", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      suggest.close();
      suggest.calls.length = 0;

      input.click();

      expect(suggest.calls).toEqual([]);
      expect(internals(suggest).isOpen).toBe(false);
    });

    it("closes at once, through close(), when the input blurs", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      suggest.calls.length = 0;

      input.blur();

      expect(suggest.calls).toEqual([["close"]]);
      expect(internals(suggest).isOpen).toBe(false);
      expect(document.querySelector(".suggestion-container")).toBeNull();
    });

    it("empties the rows and detaches the container on close, and ignores a repeated close or open", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      const inner = internals(suggest);

      expect(suggest.close()).toBeUndefined();

      expect(inner.suggestInnerEl.children.length).toBe(0);
      expect(inner.suggestEl.isConnected).toBe(false);
      suggest.close();
      suggest.open();
      suggest.open();
      expect(document.querySelectorAll(".suggestion-container").length).toBe(1);
      suggest.close();
      expect(document.querySelectorAll(".suggestion-container").length).toBe(0);
    });

    it("shows rows from showSuggestions without querying, and closes on an empty list", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      suggest.calls.length = 0;

      expect(internals(suggest).showSuggestions(["x1", "x2"])).toBeUndefined();

      expect(suggest.calls).toEqual([
        ["renderSuggestion", "x1", "suggestion-item"],
        ["renderSuggestion", "x2", "suggestion-item"],
        ["open"],
      ]);
      expect(rows(suggest)).toEqual(["x1*", "x2"]);
      suggest.calls.length = 0;

      internals(suggest).showSuggestions([]);

      expect(suggest.calls).toEqual([["close"]]);
      expect(internals(suggest).isOpen).toBe(false);
    });

    it("runs a query from onInputChange and onInputFocus called directly", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      suggest.setValue("a");
      suggest.close();
      suggest.calls.length = 0;

      internals(suggest).onInputChange();
      expect(suggest.calls[0]).toEqual(["getSuggestions", "a"]);
      expect(internals(suggest).isOpen).toBe(true);
      suggest.close();
      suggest.calls.length = 0;

      internals(suggest).onInputFocus();
      expect(suggest.calls[0]).toEqual(["getSuggestions", "a"]);
      expect(internals(suggest).isOpen).toBe(true);
    });

    it("closes on an empty result and leaves the popover alone for a falsy one", () => {
      const { suggest, input } = makeSuggest();
      input.focus();

      suggest.produce = () => undefined as unknown as string[];
      typeInto(input, "u");
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
      expect(internals(suggest).isOpen).toBe(true);

      suggest.produce = () => null as unknown as string[];
      typeInto(input, "n");
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
      expect(internals(suggest).isOpen).toBe(true);

      suggest.produce = () => [];
      typeInto(input, "e");
      expect(internals(suggest).isOpen).toBe(false);
      expect(document.querySelector(".suggestion-container")).toBeNull();
    });

    it("awaits a promised result, keeping the old rows until it resolves", async () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      let resolve!: (values: string[]) => void;
      suggest.produce = () =>
        new Promise<string[]>((r) => {
          resolve = r;
        });

      typeInto(input, "p");
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
      resolve(["late"]);
      await flushPromises();

      expect(rows(suggest)).toEqual(["late*"]);
    });

    it("drops a promised result that a newer query has superseded", async () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      const pending: Array<(values: string[]) => void> = [];
      suggest.produce = () =>
        new Promise<string[]>((r) => {
          pending.push(r);
        });

      typeInto(input, "1");
      typeInto(input, "2");
      pending[1]?.(["second"]);
      await flushPromises();
      pending[0]?.(["first"]);
      await flushPromises();

      expect(rows(suggest)).toEqual(["second*"]);
    });

    it("renders at most `limit` rows, and every row when limit is 0", () => {
      const { suggest, input } = makeSuggest();
      const many = Array.from({ length: 150 }, (_, i) => `n${i}`);
      suggest.produce = () => many;
      input.focus();
      expect(rows(suggest).length).toBe(100);

      suggest.limit = 3;
      typeInto(input, "q");
      expect(rows(suggest).length).toBe(3);

      suggest.limit = 0;
      typeInto(input, "r");
      expect(rows(suggest).length).toBe(150);
    });

    it("does not open for an input that is hidden", () => {
      const { suggest, input } = makeSuggest();
      input.setCssProps({ display: "none" });

      internals(suggest).showSuggestions(["h1"]);

      expect(internals(suggest).isOpen).toBe(false);
      expect(document.querySelector(".suggestion-container")).toBeNull();
    });

    it("moves the selection with the scope keys, wrapping at both ends", () => {
      const { suggest, input } = makeSuggest();
      input.focus();

      expect(pressKey(suggest, "ArrowDown")).toBe(false);
      expect(rows(suggest)).toEqual(["alpha", "beta*", "gamma"]);
      pressKey(suggest, "ArrowDown");
      pressKey(suggest, "ArrowDown");
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
      pressKey(suggest, "ArrowUp");
      expect(rows(suggest)).toEqual(["alpha", "beta", "gamma*"]);
      expect(pressKey(suggest, "Home")).toBe(false);
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
      expect(pressKey(suggest, "End")).toBe(false);
      expect(rows(suggest)).toEqual(["alpha", "beta", "gamma*"]);
      pressKey(suggest, "Home");
      pressKey(suggest, "N", ["Ctrl"]);
      expect(rows(suggest)).toEqual(["alpha", "beta*", "gamma"]);
      pressKey(suggest, "P", ["Ctrl"]);
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
    });

    it("selects the row under the pointer on mousemove only, not on mouseover or mouseenter", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      const items =
        internals(suggest).suggestEl.querySelectorAll(".suggestion-item");

      items[2]?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      items[2]?.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      expect(rows(suggest)).toEqual(["alpha*", "beta", "gamma"]);
      items[2]?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));

      expect(rows(suggest)).toEqual(["alpha", "beta", "gamma*"]);
    });

    it("cancels a mousedown on a row so the input keeps focus, and a click selects that row", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      const seen: Array<[string, string]> = [];
      suggest.onSelect((value, evt) => seen.push([value, evt.type]));
      const items =
        internals(suggest).suggestEl.querySelectorAll(".suggestion-item");

      const down = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
      });
      items[1]?.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
      expect(seen).toEqual([]);
      items[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      expect(seen).toEqual([["beta", "click"]]);
      expect(rows(suggest)).toEqual(["alpha", "beta*", "gamma"]);
    });

    it("selects the current row on Enter and passes the keyboard event on", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      const seen: Array<[string, string]> = [];
      suggest.onSelect((value, evt) => seen.push([value, evt.type]));
      pressKey(suggest, "ArrowDown");

      expect(pressKey(suggest, "Enter")).toBe(false);

      expect(seen).toEqual([["beta", "keydown"]]);
    });

    it("closes on Escape, and reopens when the user types again", () => {
      const { suggest, input } = makeSuggest();
      input.focus();

      expect(pressKey(suggest, "Escape")).toBe(false);
      expect(internals(suggest).isOpen).toBe(false);
      expect(document.activeElement).toBe(input);
      typeInto(input, "a");

      expect(internals(suggest).isOpen).toBe(true);
    });

    // Observed: the base selectSuggestion only calls the onSelect callback. It
    // does not set the input's value and does not close the popover, so a
    // consumer's override does both itself.
    it("calls only the onSelect callback from the base selectSuggestion", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      const seen: Array<[string, string]> = [];
      suggest.onSelect((value, evt) => seen.push([value, evt.type]));

      const returned = suggest.selectSuggestion(
        "beta",
        new MouseEvent("click"),
      );

      expect(returned).toBeUndefined();
      expect(seen).toEqual([["beta", "click"]]);
      expect(input.value).toBe("");
      expect(internals(suggest).isOpen).toBe(true);
    });

    it("keeps only the latest onSelect callback, and onSelect returns the suggest", () => {
      const { suggest } = makeSuggest();
      const seen: string[] = [];

      expect(suggest.onSelect(() => seen.push("first"))).toBe(suggest);
      suggest.onSelect(() => seen.push("second"));
      suggest.selectSuggestion("x", new MouseEvent("click"));

      expect(seen).toEqual(["second"]);
    });

    it("runs a subclass selectSuggestion on click, and its super call is what reaches onSelect", () => {
      const seen: string[] = [];
      class Overriding extends RecordingSuggest {
        selectSuggestion(value: string, evt: MouseEvent | KeyboardEvent): void {
          seen.push(`override:${value}`);
          if (value === "beta") super.selectSuggestion(value, evt);
          this.setValue(value);
          this.close();
        }
      }
      const input = addInput();
      const suggest = new Overriding(new App(), input);
      suggest.onSelect((value) => seen.push(`onSelect:${value}`));
      input.focus();
      const items =
        internals(suggest).suggestEl.querySelectorAll(".suggestion-item");

      items[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(seen).toEqual(["override:alpha"]);
      suggest.setValue("");
      input.blur();
      input.focus();
      const again =
        internals(suggest).suggestEl.querySelectorAll(".suggestion-item");
      seen.length = 0;
      again[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      expect(seen).toEqual(["override:beta", "onSelect:beta"]);
      expect(input.value).toBe("beta");
      expect(internals(suggest).isOpen).toBe(false);
    });

    it("leaves a popover open when an overriding selectSuggestion does not close it", () => {
      class NoClose extends RecordingSuggest {
        selectSuggestion(): void {}
      }
      const input = addInput();
      const suggest = new NoClose(new App(), input);
      input.focus();

      internals(suggest)
        .suggestEl.querySelector(".suggestion-item")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

      expect(internals(suggest).isOpen).toBe(true);
    });

    // Divergence: the real class reads and writes `innerText` here.
    it("reads and writes a contenteditable div as well as an input", () => {
      const div = createDiv();
      div.setAttr("contenteditable", "true");
      document.body.appendChild(div);
      const calls: string[] = [];
      class DivSuggest extends AbstractInputSuggest<string> {
        protected getSuggestions(query: string): string[] {
          calls.push(query);
          return ["d1"];
        }
        renderSuggestion(value: string, el: HTMLElement): void {
          el.setText(value);
        }
      }
      const suggest = new DivSuggest(new App(), div);

      suggest.setValue("hello");

      expect(div.textContent).toBe("hello");
      expect(suggest.getValue()).toBe("hello");
      expect("value" in div).toBe(false);
      div.focus();
      expect(calls).toEqual(["hello"]);
      expect(internals(suggest).isOpen).toBe(true);
      div.blur();
      expect(internals(suggest).isOpen).toBe(false);
    });

    // Observed: `getSuggestions` and `renderSuggestion` are looked up on the
    // instance when first needed, so a subclass that omits one throws a
    // TypeError at that point (the real messages name `this.getSuggestions` and
    // `this.chooser.renderSuggestion`).
    it("throws a TypeError when a subclass omits an abstract member", () => {
      const BareSuggest = AbstractInputSuggest as unknown as new (
        app: App,
        el: HTMLInputElement,
      ) => object;
      const input = addInput();
      // Focus before constructing, so the focus listener does not throw inside
      // the event dispatch.
      input.focus();
      const bare = new BareSuggest(new App(), input);

      expect(() => internals(bare).onInputChange()).toThrow(TypeError);
      expect(() => internals(bare).showSuggestions(["x"])).toThrow(TypeError);
    });

    // Not modeled (see the list at the top of this block): the geometry
    // methods exist so a consumer can call them, and do nothing.
    it("keeps reposition and autoReposition as no-ops", () => {
      const { suggest, input } = makeSuggest();
      input.focus();
      const before = internals(suggest).suggestEl.outerHTML;

      expect(
        internals(suggest).reposition({ top: 1, bottom: 2 }),
      ).toBeUndefined();
      expect(internals(suggest).autoReposition()).toBeUndefined();

      expect(internals(suggest).suggestEl.outerHTML).toBe(before);
    });
  });
});

describe("Obsidian stub contract: normalizePath", () => {
  // Observed on Obsidian 1.14.4 desktop (Windows), indirectly:
  // `fileManager.renameFile(f, "a//r3.md")` left `f.path` as "a/r3.md".
  // `normalizePath` itself is not reachable from the console.
  it("collapses repeated forward slashes", () => {
    expect(normalizePath("a//r3.md")).toBe("a/r3.md");
    expect(normalizePath("a///b////c.md")).toBe("a/b/c.md");
  });

  // From the 1.13.7 source audit (#372); not reachable from the console.
  // Re-confirmed indirectly on 1.14.4 by the normalize-path probe.
  it("treats backslashes as separators and turns them into forward slashes", () => {
    expect(normalizePath("a\\b.md")).toBe("a/b.md");
    expect(normalizePath("a\\\\b/\\c.md")).toBe("a/b/c.md");
  });

  // From the 1.13.7 source audit (#372); not reachable from the console.
  // Re-confirmed indirectly on 1.14.4 by the normalize-path probe.
  it("trims leading and trailing slashes", () => {
    expect(normalizePath("/a/b/")).toBe("a/b");
    expect(normalizePath("//a/b.md//")).toBe("a/b.md");
    expect(normalizePath("\\a\\")).toBe("a");
  });

  // From the 1.13.7 source audit (#372); not reachable from the console.
  // Re-confirmed indirectly on 1.14.4 by the normalize-path probe.
  it("returns the vault root '/' for an empty path or a path of only slashes", () => {
    expect(normalizePath("")).toBe("/");
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("//\\\\")).toBe("/");
  });

  // From the 1.13.7 source audit (#372); not reachable from the console.
  // Re-confirmed indirectly on 1.14.4 by the normalize-path probe.
  it("turns non-breaking spaces into regular spaces", () => {
    expect(normalizePath("My\u00a0Folder/a\u202fb.md")).toBe(
      "My Folder/a b.md",
    );
  });

  // From the 1.13.7 source audit (#372); not reachable from the console.
  // Re-confirmed indirectly on 1.14.4 by the normalize-path probe.
  it("applies Unicode NFC normalization", () => {
    const decomposed = "Cafe\u0301/re\u0301sume\u0301.md";
    expect(normalizePath(decomposed)).toBe("Caf\u00e9/r\u00e9sum\u00e9.md");
  });

  // From the 1.13.7 source audit (#372); not reachable from the console.
  // Re-confirmed indirectly on 1.14.4 by the normalize-path probe.
  it("leaves an already normalized path unchanged", () => {
    expect(normalizePath("RSS articles/Feed name/a.md")).toBe(
      "RSS articles/Feed name/a.md",
    );
  });
});

describe("Obsidian stub contract: vault reads", () => {
  describe("vault: reading a missing file", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): `adapter.read` of a
    // missing path rejects with Node's ENOENT error (with `code`), naming the
    // absolute path.
    it("adapter.read throws ENOENT for a missing path", async () => {
      const { vault } = new App();

      const error: unknown = await vault.adapter
        .read("probe-missing.md")
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({ code: "ENOENT" });
      expect((error as Error).message).toMatch(
        /^ENOENT: no such file or directory, open '.*probe-missing\.md'$/,
      );
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `vault.read` of a TFile
    // whose file was removed on disk through the adapter rejects with the same
    // ENOENT error.
    it("vault.read throws ENOENT for a file removed on disk", async () => {
      const { vault } = new App();
      const file = await vault.create("probe-read.md", "hello");
      await vault.adapter.remove("probe-read.md");

      const error: unknown = await vault.read(file).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({ code: "ENOENT" });
      expect((error as Error).message).toMatch(
        /^ENOENT: no such file or directory, open '.*probe-read\.md'$/,
      );
    });
  });

  describe("vault.cachedRead", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows) by reading the shipped
    // `Vault`/`TFile` implementation in the running renderer: `cachedRead`
    // returns the vault's in-memory content cache and reads from disk only on a
    // miss; `read` (and so a miss) caches the content; `create` writes to disk
    // without caching. The cache is keyed by the TFile, so it survives an
    // `adapter.remove` and follows a rename, and `adapter.read` bypasses it.
    // Content longer than the cache limit is not held.
    it("serves content cached by an earlier read after the file is removed on disk", async () => {
      const { vault } = new App();
      const file = await vault.create("probe-cached.md", "hello world");
      await vault.read(file);
      await vault.adapter.remove("probe-cached.md");

      await expect(vault.cachedRead(file)).resolves.toBe("hello world");
    });

    it("reads through and caches on a miss", async () => {
      const { vault } = new App();
      const file = await vault.create("probe-cached.md", "hello world");

      await expect(vault.cachedRead(file)).resolves.toBe("hello world");
      await vault.adapter.remove("probe-cached.md");

      await expect(vault.cachedRead(file)).resolves.toBe("hello world");
    });

    // `create` writes to disk without caching, so a file removed before any
    // read has nothing cached to serve and falls through to `read`.
    it("throws ENOENT when the file is removed before it is ever cached", async () => {
      const { vault } = new App();
      const file = await vault.create("probe-uncached.md", "hello world");
      await vault.adapter.remove("probe-uncached.md");

      const error: unknown = await vault
        .cachedRead(file)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({ code: "ENOENT" });
      expect((error as Error).message).toMatch(
        /^ENOENT: no such file or directory, open '.*probe-uncached\.md'$/,
      );
    });

    // Only `vault.read` fills the cache; `adapter.read` bypasses it.
    it("is not populated by adapter.read", async () => {
      const { vault } = new App();
      const file = await vault.create("probe-adapter.md", "hello world");
      await vault.adapter.read("probe-adapter.md");
      await vault.adapter.remove("probe-adapter.md");

      const error: unknown = await vault
        .cachedRead(file)
        .catch((e: unknown) => e);

      expect(error).toMatchObject({ code: "ENOENT" });
    });

    // The cache is keyed by the TFile, so a rename keeps the entry.
    it("follows the file across a rename", async () => {
      const app = new App();
      const { vault } = app;
      const file = await vault.create("probe-before.md", "hello world");
      await vault.read(file);
      await app.fileManager.renameFile(file, "probe-after.md");
      await vault.adapter.remove("probe-after.md");

      await expect(vault.cachedRead(file)).resolves.toBe("hello world");
    });

    it("caches content up to the file cache limit but not past it", async () => {
      const { vault } = new App();
      // The observed default limit is 65536 characters.
      const atLimit = await vault.create(
        "probe-at-limit.md",
        "x".repeat(65536),
      );
      await vault.read(atLimit);
      await vault.adapter.remove("probe-at-limit.md");
      await expect(vault.cachedRead(atLimit)).resolves.toHaveLength(65536);

      const overLimit = await vault.create(
        "probe-over-limit.md",
        "x".repeat(65537),
      );
      await vault.read(overLimit);
      await vault.adapter.remove("probe-over-limit.md");
      const error: unknown = await vault
        .cachedRead(overLimit)
        .catch((e: unknown) => e);

      expect(error).toMatchObject({ code: "ENOENT" });
    });
  });

  describe("vault.process", () => {
    // Documented in the shipped API typings (obsidian.d.ts, `@since 1.1.0`):
    // `process` reads the file, passes its current content to the callback,
    // writes the callback's return value, and resolves with the written text.
    it("rewrites the file with the callback's return value", async () => {
      const { vault } = new App();
      const file = await vault.create("probe-process.md", "Hello");

      const written = await vault.process(file, (data) =>
        data.replace("Hello", "World"),
      );

      expect(written).toBe("World");
      await expect(vault.read(file)).resolves.toBe("World");
    });

    // `process` reads from disk first, so a file removed on disk rejects with
    // ENOENT before the callback runs.
    it("throws ENOENT for a file removed on disk without running the callback", async () => {
      const { vault } = new App();
      const file = await vault.create("probe-process-missing.md", "Hello");
      await vault.adapter.remove("probe-process-missing.md");
      let callbackRan = false;

      const error: unknown = await vault
        .process(file, () => {
          callbackRan = true;
          return "World";
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({ code: "ENOENT" });
      expect(callbackRan).toBe(false);
    });
  });
});

describe("Obsidian stub contract: lifecycle and workspace", () => {
  describe("component lifecycle", () => {
    /** Counts `onload` and `onunload` calls, the observable signs of loading. */
    const trackLifecycle = (
      component: Component,
    ): { loads: number; unloads: number } => {
      const counts = { loads: 0, unloads: 0 };
      component.onload = () => {
        counts.loads++;
      };
      component.onunload = () => {
        counts.unloads++;
      };
      return counts;
    };

    // Observed on Obsidian 1.14.4 desktop (Windows): a callback passed to
    // `register` runs when the component unloads.
    it("runs registered callbacks on unload", () => {
      const component = new Component();
      component.load();
      let ran = 0;
      component.register(() => {
        ran++;
      });

      expect(ran).toBe(0);
      component.unload();
      expect(ran).toBe(1);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): a `registerDomEvent`
    // listener fires before `unload()` and is removed by it (1 click counted
    // before unload, none after).
    it("removes registered DOM listeners on unload", () => {
      const component = new Component();
      component.load();
      const el = createDiv();
      let clicks = 0;
      component.registerDomEvent(el, "click", () => {
        clicks++;
      });

      el.click();
      component.unload();
      el.click();

      expect(clicks).toBe(1);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `addChild` on a loaded
    // parent loads the child immediately, and the parent's `unload()` unloads
    // the child (its `onunload` runs).
    it("loads a child added to a loaded parent and unloads it with the parent", () => {
      const parent = new Component();
      parent.load();
      const child = new Component();
      const counts = trackLifecycle(child);

      parent.addChild(child);
      expect(counts).toEqual({ loads: 1, unloads: 0 });

      parent.unload();
      expect(counts).toEqual({ loads: 1, unloads: 1 });
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `addChild` on an unloaded
    // parent does not load the child; the parent's later `load()` does.
    it("defers loading a child added to an unloaded parent until the parent loads", () => {
      const parent = new Component();
      const child = new Component();
      const counts = trackLifecycle(child);

      parent.addChild(child);
      expect(counts.loads).toBe(0);

      parent.load();
      expect(counts.loads).toBe(1);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): the probe reached
    // `Component` as the base class of a plugin instance, so a plugin gets the
    // same unload cleanup.
    it("gives plugins the component unload cleanup", () => {
      class ProbePlugin extends Plugin {}
      const plugin = new ProbePlugin(new App(), {
        id: "probe",
        name: "Probe",
        version: "0.0.0",
        minAppVersion: "1.0.0",
        author: "probe",
        description: "",
      });
      plugin.load();
      let ran = 0;
      plugin.register(() => {
        ran++;
      });

      plugin.unload();

      expect(ran).toBe(1);
    });

    // Not probed: views extend `Component` in the API typings
    // (`ItemView extends View extends Component`), so they share its cleanup.
    it("gives views the component unload cleanup", () => {
      class ProbeView extends ItemView {
        getViewType(): string {
          return "probe-view";
        }
        getDisplayText(): string {
          return "Probe";
        }
      }
      const leaf = { app: new App() } as unknown as WorkspaceLeaf;
      const view = new ProbeView(leaf);
      view.load();
      const el = createDiv();
      let clicks = 0;
      view.registerDomEvent(el, "click", () => {
        clicks++;
      });

      view.unload();
      el.click();

      expect(clicks).toBe(0);
    });
  });

  describe("workspace leaves", () => {
    /** A leaf the workspace tracks, showing a view of the given type. */
    const openLeaf = (app: App, viewType: string): WorkspaceLeaf => {
      const leaf = app.workspace.getLeaf("tab");
      leaf.view = { getViewType: () => viewType } as unknown as ItemView;
      return leaf;
    };

    // Observed on Obsidian 1.14.4 desktop (Windows): `getLeavesOfType`
    // returns only leaves showing a view of that type. It returned 0 leaves
    // for "markdown" and for an unknown type while rss-dashboard-view,
    // file-explorer and backlink leaves were open.
    it("returns only leaves whose view has the requested type", () => {
      const app = new App();
      const dashboard = openLeaf(app, "rss-dashboard-view");
      openLeaf(app, "file-explorer");
      openLeaf(app, "backlink");

      expect(app.workspace.getLeavesOfType("markdown")).toEqual([]);
      expect(app.workspace.getLeavesOfType("definitely-not-a-view")).toEqual(
        [],
      );
      expect(app.workspace.getLeavesOfType("rss-dashboard-view")).toEqual([
        dashboard,
      ]);
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `revealLeaf` is a
    // function. Its Promise<void> return comes from the API typings.
    it("has revealLeaf, which resolves", async () => {
      const app = new App();
      const leaf = openLeaf(app, "rss-dashboard-view");

      expect(typeof app.workspace.revealLeaf).toBe("function");
      await expect(app.workspace.revealLeaf(leaf)).resolves.toBeUndefined();
    });
  });
});

describe("Obsidian stub contract: trashing a folder", () => {
  describe("fileManager.trashFile on a folder", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): after
    // `fileManager.trashFile(folder)` where the folder holds `c.md`, the
    // folder and the child are gone from the vault index, and the child is
    // gone on disk (`adapter.exists` is false).
    it("removes the folder and its child from the index and disk", async () => {
      const app = new App();
      const { vault } = app;
      await vault.createFolder("probe/tf");
      await vault.create("probe/tf/c.md", "c");
      const folder = vault.getAbstractFileByPath("probe/tf");
      if (!(folder instanceof TFolder)) throw new Error("folder not indexed");

      await app.fileManager.trashFile(folder);

      expect(vault.getAbstractFileByPath("probe/tf")).toBeNull();
      expect(vault.getAbstractFileByPath("probe/tf/c.md")).toBeNull();
      expect(await vault.adapter.exists("probe/tf/c.md")).toBe(false);
    });
  });
});

describe("Obsidian stub contract: TFile names and adapter paths", () => {
  describe("TFile names and adapter paths", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): `basename` is the name
    // up to its last dot, and `extension` is what follows it.
    it("splits a dotted file name at its last dot", async () => {
      const { vault } = new App();
      await vault.createFolder("dir");

      const file = await vault.create("dir/my.file.name.md", "");

      expect(file.path).toBe("dir/my.file.name.md");
      expect(file.name).toBe("my.file.name.md");
      expect(file.basename).toBe("my.file.name");
      expect(file.extension).toBe("md");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): a name without a dot
    // is its own basename, with an empty extension.
    it("gives an extensionless file an empty extension", async () => {
      const { vault } = new App();
      await vault.createFolder("dir");

      const file = await vault.create("dir/noext", "");

      expect(file.name).toBe("noext");
      expect(file.basename).toBe("noext");
      expect(file.extension).toBe("");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): `getBasePath` is a
    // function returning the vault's absolute path, and `getFullPath("a/b.md")`
    // is the vault path joined onto it, in OS separators
    // (`C:\Obsidian\rss-372-scratch\a\b.md`). The stub is OS-independent, so
    // it always joins with "/".
    it("resolves a vault path against the base path", () => {
      const adapter = new App().vault.adapter as unknown as {
        getBasePath(): string;
        getFullPath(path: string): string;
      };

      const basePath = adapter.getBasePath();

      expect(basePath.length).toBeGreaterThan(0);
      expect(adapter.getFullPath("a/b.md")).toBe(`${basePath}/a/b.md`);
    });
  });
});

describe("Obsidian stub contract: adapter.remove", () => {
  // Observed on Obsidian 1.14.4 desktop (Windows): `adapter.remove` of a
  // missing path rejects with Node's ENOENT error (with `code`), naming the
  // absolute path and the `unlink` syscall.
  it("throws ENOENT for a missing path", async () => {
    const { vault } = new App();

    const error: unknown = await vault.adapter
      .remove("probe-missing.md")
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ code: "ENOENT" });
    expect((error as Error).message).toMatch(
      /^ENOENT: no such file or directory, unlink '.*probe-missing\.md'$/,
    );
  });

  // Observed on Obsidian 1.14.4 desktop (Windows): `adapter.remove` of a
  // folder rejects with EPERM (with `code`) and leaves the folder in place.
  // Node on Linux and macOS reports EISDIR instead; the stub models the
  // observed Windows error, and callers should rely only on it throwing.
  it("throws EPERM for a folder and keeps it", async () => {
    const { vault } = new App();
    await vault.adapter.mkdir("probe-folder");

    const error: unknown = await vault.adapter
      .remove("probe-folder")
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ code: "EPERM" });
    expect((error as Error).message).toMatch(
      /^EPERM: operation not permitted, unlink '.*probe-folder'$/,
    );
    expect(await vault.adapter.exists("probe-folder")).toBe(true);
  });

  // Observed on Obsidian 1.14.4 desktop (Windows): `adapter.remove` of an
  // existing file deletes it (a later read throws ENOENT, see "vault reads").
  it("removes an existing file", async () => {
    const { vault } = new App();
    await vault.adapter.mkdir("probe");
    await vault.adapter.write("probe/r.md", "hello");

    await expect(vault.adapter.remove("probe/r.md")).resolves.toBeUndefined();

    expect(await vault.adapter.exists("probe/r.md")).toBe(false);
  });
});

describe("Obsidian stub contract: renaming", () => {
  describe("fileManager.renameFile", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): after
    // `fileManager.renameFile(f, "a/r2.md")`, `vault.read(f)` returns the old
    // content, `f.path` is the new path, and the old path is no longer
    // indexed. The stub also moves the file on disk (`adapter.exists`).
    it("moves the file with its content to the new path", async () => {
      const app = new App();
      const { vault } = app;
      await vault.createFolder("a");
      const file = await vault.create("a/r1.md", "hello");

      await app.fileManager.renameFile(file, "a/r2.md");

      expect(file.path).toBe("a/r2.md");
      expect(file.name).toBe("r2.md");
      expect(file.basename).toBe("r2");
      expect(file.extension).toBe("md");
      expect(await vault.read(file)).toBe("hello");
      expect(vault.getAbstractFileByPath("a/r1.md")).toBeNull();
      expect(vault.getAbstractFileByPath("a/r2.md")).toBe(file);
      expect(await vault.adapter.exists("a/r1.md")).toBe(false);
      expect(await vault.adapter.exists("a/r2.md")).toBe(true);
      expect(await vault.adapter.read("a/r2.md")).toBe("hello");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows):
    // `fileManager.renameFile(f, "a//r3.md")` leaves `f.path` as "a/r3.md".
    it("normalizes the new path", async () => {
      const app = new App();
      const { vault } = app;
      await vault.createFolder("a");
      const file = await vault.create("a/r1.md", "hello");

      await app.fileManager.renameFile(file, "a//r3.md");

      expect(file.path).toBe("a/r3.md");
      expect(vault.getAbstractFileByPath("a/r3.md")).toBe(file);
      expect(await vault.read(file)).toBe("hello");
    });

    // Observed on Obsidian 1.14.4 desktop (Windows): renaming onto an
    // existing path throws "Destination file already exists!".
    it("throws when the destination exists, leaving both files alone", async () => {
      const app = new App();
      const { vault } = app;
      await vault.createFolder("a");
      const file = await vault.create("a/r1.md", "one");
      const other = await vault.create("a/taken.md", "two");

      await expect(
        app.fileManager.renameFile(file, "a/taken.md"),
      ).rejects.toThrow("Destination file already exists!");

      expect(file.path).toBe("a/r1.md");
      expect(await vault.read(file)).toBe("one");
      expect(await vault.read(other)).toBe("two");
      expect(vault.getAbstractFileByPath("a/r1.md")).toBe(file);
      expect(vault.getAbstractFileByPath("a/taken.md")).toBe(other);
    });
  });

  describe("vault.rename", () => {
    // Observed on Obsidian 1.14.4 desktop (Windows): `vault.rename` onto an
    // existing path throws "Destination file already exists!".
    it("throws when the destination exists", async () => {
      const { vault } = new App();
      await vault.createFolder("a");
      const file = await vault.create("a/r1.md", "one");
      await vault.create("a/taken.md", "two");

      await expect(vault.rename(file, "a/taken.md")).rejects.toThrow(
        "Destination file already exists!",
      );
      expect(await vault.read(file)).toBe("one");
    });
  });
});

describe("Obsidian stub contract: external writes and vault events", () => {
  // Ledger: "External writes and vault events" in
  // `obsidian-console-probes.md` (#1403), observed on Obsidian 1.14.4 desktop
  // (Windows 11). An external write is what an Obsidian Sync delivery looks
  // like to the plugin: a file that changed behind the vault adapter.
  type VaultEvent = [name: string, ...args: unknown[]];
  // `App` as a type is the real one; `new App()` is typed as the stub.
  type StubApp = Awaited<ReturnType<typeof setup>>["app"];
  type StubVault = StubApp["vault"];

  const manifest = {
    id: "probe",
    name: "Probe",
    version: "0.0.0",
    minAppVersion: "1.0.0",
    author: "probe",
    description: "",
  };

  async function setup() {
    const app = new App();
    const { vault } = app;
    await vault.createFolder("feeds");
    await vault.create("feeds/a.json", "{}");
    const events: VaultEvent[] = [];
    for (const name of ["modify", "create", "delete", "rename", "raw"]) {
      vault.on(name, (...args: unknown[]) => events.push([name, ...args]));
    }
    return { app, vault, events };
  }

  const pathOf = (arg: unknown): string =>
    typeof arg === "string" ? arg : (arg as { path: string }).path;

  const pathsOf = (events: VaultEvent[], name: string): string[] =>
    events
      .filter(([eventName]) => eventName === name)
      .map(([, arg]) => pathOf(arg));

  const withoutRaw = (events: VaultEvent[]): VaultEvent[] =>
    events.filter(([name]) => name !== "raw");

  describe("event registration", () => {
    // Obsidian's `Events`: `on()` returns an `EventRef`, `offref()` detaches
    // it, and `trigger()` calls every handler for the name.
    it("calls a handler on trigger and stops after offref", async () => {
      const { vault } = await setup();
      const calls: unknown[][] = [];
      const ref = vault.on("custom", (...args: unknown[]) => calls.push(args));

      vault.trigger("custom", 1, "two");
      vault.offref(ref);
      vault.trigger("custom", 3);

      expect(calls).toEqual([[1, "two"]]);
    });

    it("detaches a handler when its owner unloads", async () => {
      const { vault } = await setup();
      class ProbePlugin extends Plugin {}
      const plugin = new ProbePlugin(new App(), manifest);
      plugin.load();
      const calls: unknown[][] = [];
      plugin.registerEvent(
        vault.on("custom", (...args: unknown[]) => calls.push(args)),
      );

      plugin.unload();
      vault.trigger("custom");

      expect(calls).toEqual([]);
    });
  });

  describe("modify, create and delete", () => {
    // Ledger rows a3 (modify) and a4 (create, delete): each fires the
    // matching `vault.on` event with the file, and `adapter.stat` reports it.
    it("fires modify for an external write to an existing file", async () => {
      const { vault, events } = await setup();
      const before = await vault.adapter.stat("feeds/a.json");

      vault.externalWrite("feeds/a.json", "{ }");

      expect(pathsOf(events, "modify")).toEqual(["feeds/a.json"]);
      expect(pathsOf(events, "create")).toEqual([]);
      const after = await vault.adapter.stat("feeds/a.json");
      expect(after?.size).toBe((before?.size ?? 0) + 1);
      expect(after?.mtime).toBeGreaterThan(before?.mtime ?? 0);
      expect(await vault.adapter.read("feeds/a.json")).toBe("{ }");
    });

    // Ledger "Real Sync pass, run 1": Sync keeps the sender's mtime and size
    // on a delivered file.
    it("keeps the mtime an external write is given", async () => {
      const { vault } = await setup();

      vault.externalWrite("feeds/a.json", "{ }", { mtime: 1_234 });

      expect(await vault.adapter.stat("feeds/a.json")).toMatchObject({
        mtime: 1_234,
        size: 3,
      });
    });

    it("fires create for an external write to a new file and stat sees it", async () => {
      const { vault, events } = await setup();
      expect(await vault.adapter.stat("feeds/new.json")).toBeNull();

      vault.externalWrite("feeds/new.json", "[1,2,3]");

      expect(pathsOf(events, "create")).toEqual(["feeds/new.json"]);
      expect(pathsOf(events, "modify")).toEqual([]);
      expect(await vault.adapter.stat("feeds/new.json")).toMatchObject({
        type: "file",
        size: 7,
      });
      expect(vault.getAbstractFileByPath("feeds/new.json")).not.toBeNull();
    });

    it("fires delete for an external delete and stat reports it gone", async () => {
      const { vault, events } = await setup();

      vault.externalDelete("feeds/a.json");

      expect(pathsOf(events, "delete")).toEqual(["feeds/a.json"]);
      expect(await vault.adapter.stat("feeds/a.json")).toBeNull();
      expect(await vault.adapter.exists("feeds/a.json")).toBe(false);
      expect(vault.getAbstractFileByPath("feeds/a.json")).toBeNull();
    });
  });

  describe("rename", () => {
    // Ledger row a4: a rename from outside arrives as `create` (new path),
    // then `delete` (old path), and never as `rename`.
    it("arrives as create for the new path, then delete for the old, with no rename", async () => {
      const { vault, events } = await setup();

      vault.externalRename("feeds/a.json", "feeds/b.json");

      expect(
        withoutRaw(events).map(([name, file]) => [name, pathOf(file)]),
      ).toEqual([
        ["create", "feeds/b.json"],
        ["delete", "feeds/a.json"],
      ]);
      expect(await vault.adapter.exists("feeds/a.json")).toBe(false);
      expect(await vault.adapter.read("feeds/b.json")).toBe("{}");
    });
  });

  describe("delete then create within one watcher tick", () => {
    // Ledger row a4: a delete then a create of one path, back to back,
    // collapses to one `modify`, with no `delete` and no `create`.
    it("collapses to a single modify", async () => {
      const { vault, events } = await setup();

      vault.externalTick(() => {
        vault.externalDelete("feeds/a.json");
        vault.externalWrite("feeds/a.json", "[]");
      });

      expect(withoutRaw(events).map(([name]) => name)).toEqual(["modify"]);
      expect(await vault.adapter.read("feeds/a.json")).toBe("[]");
    });
  });

  describe("hidden paths", () => {
    // Ledger row b1: nothing under a dot-folder fires a `vault.on` event
    // except `raw`, and `adapter.stat` sees every step.
    it("fires only raw for a path under a dot folder, and stat still sees it", async () => {
      const { vault, events } = await setup();
      vault.addFolderOnDisk(".sync-probe");

      vault.externalWrite(".sync-probe/p.json", "{}");
      expect(await vault.adapter.stat(".sync-probe/p.json")).toMatchObject({
        type: "file",
        size: 2,
      });
      vault.externalWrite(".sync-probe/p.json", "{ }");
      vault.externalRename(".sync-probe/p.json", ".sync-probe/q.json");
      vault.externalDelete(".sync-probe/q.json");

      expect(withoutRaw(events)).toEqual([]);
      expect(pathsOf(events, "raw")).toContain(".sync-probe/p.json");
      expect(await vault.adapter.stat(".sync-probe/q.json")).toBeNull();
    });
  });

  describe("raw", () => {
    // Ledger, "What the table means": `raw` fires for every case, with the
    // changed path as its only argument.
    it.each([
      [
        "a write",
        (vault: StubVault) => vault.externalWrite("feeds/a.json", "1"),
      ],
      [
        "a create",
        (vault: StubVault) => vault.externalWrite("feeds/n.json", "1"),
      ],
      ["a delete", (vault: StubVault) => vault.externalDelete("feeds/a.json")],
    ])("fires with the path alone for %s", async (label, act) => {
      const { vault, events } = await setup();

      act(vault);

      const raw = events.filter(([name]) => name === "raw");
      expect(raw).toHaveLength(1);
      expect(raw[0]).toHaveLength(2);
      expect(raw[0]?.[1]).toBe(
        label === "a create" ? "feeds/n.json" : "feeds/a.json",
      );
    });

    it("fires for both paths of a rename", async () => {
      const { vault, events } = await setup();

      vault.externalRename("feeds/a.json", "feeds/b.json");

      expect(pathsOf(events, "raw").sort()).toEqual([
        "feeds/a.json",
        "feeds/b.json",
      ]);
    });
  });

  describe("identical bytes", () => {
    // Ledger row a5: writing identical bytes still changes the mtime and
    // still fires `modify`; the size stays the same.
    it("changes mtime and fires modify while the size stays", async () => {
      const { vault, events } = await setup();
      const before = await vault.adapter.stat("feeds/a.json");

      vault.externalWrite("feeds/a.json", "{}");

      expect(pathsOf(events, "modify")).toEqual(["feeds/a.json"]);
      const after = await vault.adapter.stat("feeds/a.json");
      expect(after?.size).toBe(before?.size);
      expect(after?.mtime).toBeGreaterThan(before?.mtime ?? 0);
    });
  });

  describe("bootstrap pointer", () => {
    function pluginWithPointer(app: StubApp) {
      const dir = `${app.vault.configDir}/plugins/probe`;
      class ProbePlugin extends Plugin {
        external = 0;
        onExternalSettingsChange(): void {
          this.external++;
        }
      }
      app.vault.addFolderOnDisk(dir);
      const plugin = new ProbePlugin(app, { ...manifest, dir });
      return { plugin, pointer: `${dir}/data.json` };
    }

    // Ledger row c1: a change to `<configDir>/plugins/<id>/data.json` calls
    // `onExternalSettingsChange` once and fires no `vault.on` event but `raw`.
    it("calls onExternalSettingsChange once and fires no vault event but raw", async () => {
      const { app, vault, events } = await setup();
      const { plugin, pointer } = pluginWithPointer(app);
      await vault.adapter.write(pointer, "{}");

      vault.externalWrite(pointer, '{"a":1}');

      expect(plugin.external).toBe(1);
      expect(withoutRaw(events)).toEqual([]);
      expect(pathsOf(events, "raw")).toContain(pointer);
      expect(await vault.adapter.stat(pointer)).toMatchObject({ size: 7 });
    });

    it("does not call onExternalSettingsChange for other files", async () => {
      const { app, vault } = await setup();
      const { plugin } = pluginWithPointer(app);

      vault.externalWrite("feeds/a.json", "{ }");

      expect(plugin.external).toBe(0);
    });
  });
});
