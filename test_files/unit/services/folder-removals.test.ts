import { describe, expect, it } from "vitest";
import {
  folderRemovalKey,
  isDeletedFolderPath,
  withoutDeletedFolders,
} from "../../../src/services/folder-removals";

const DELETED_AT = 1000;

const deleted = (...paths: string[]): Map<string, number> =>
  new Map(paths.map((path) => [folderRemovalKey(path), DELETED_AT]));

const folder = (name: string, subfolders: unknown[] = [], createdAt = 1) => ({
  name,
  subfolders,
  createdAt,
});

describe("deleted folders (#2290)", () => {
  it("takes out a deleted folder with its subfolders and keeps the rest", () => {
    const folders = [
      folder("News", [folder("Tech"), folder("World")]),
      folder("Z", [folder("Sub")]),
    ];

    const result = withoutDeletedFolders(
      { folders },
      deleted("News/Tech", "Z"),
    );

    expect(result.folders).toEqual([folder("News", [folder("World")])]);
    expect(folders[0].subfolders).toHaveLength(2);
  });

  it("changes nothing when no listed folder was deleted", () => {
    const lists = {
      folders: [folder("News")],
      feeds: [{ feedId: "x", folder: "Gone" }],
    };

    expect(withoutDeletedFolders(lists, deleted("Z"))).toEqual({});
  });

  it("keeps a folder made after the delete, and the feeds in it", () => {
    const lists = {
      folders: [folder("Z", [], DELETED_AT + 1)],
      feeds: [{ feedId: "x", folder: "Z" }],
    };

    expect(withoutDeletedFolders(lists, deleted("Z"))).toEqual({});
  });

  it("moves a feed to the top level, or to the folder the other side has it in", () => {
    const lists = {
      folders: [folder("Y")],
      feeds: [
        { feedId: "x", folder: "Z" },
        { feedId: "y", folder: "Z/Sub" },
      ],
    };
    const other = { feeds: [{ feedId: "x", folder: "Y" }] };

    const { feeds } = withoutDeletedFolders(lists, deleted("Z"), [other]);

    expect(feeds).toEqual([
      { feedId: "x", folder: "Y" },
      { feedId: "y", folder: "" },
    ]);
  });

  it("does not call a missing folder deleted without a record of it", () => {
    expect(isDeletedFolderPath("Lost", [], deleted("Z"))).toBe(false);
    expect(isDeletedFolderPath("Z/Sub", [], deleted("Z"))).toBe(true);
    expect(isDeletedFolderPath("Z", [folder("Z")], deleted("Z"))).toBe(false);
  });

  it("leaves feeds without a folder alone when that folder was deleted", () => {
    const lists = {
      folders: [],
      feeds: [{ feedId: "x", folder: "Uncategorized" }],
    };

    expect(withoutDeletedFolders(lists, deleted("Uncategorized"))).toEqual({});
  });
});
