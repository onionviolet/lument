/// <reference types="vite/client" />
declare module "mammoth/mammoth.browser" {
  import mammoth from "mammoth";
  export default mammoth;
}
interface Window {
  lumenDesktop?: {
    saveDownload?: (name: string, blob: Blob) => Promise<boolean>;
    backupFolder?: () => Promise<string | null>;
    chooseBackupFolder?: () => Promise<string | null>;
    clearBackupFolder?: () => Promise<void>;
    saveToBackupFolder?: (name: string, blob: Blob) => Promise<string>;
    reader?: {
      state: () => Promise<import("./FolderReader").ReaderState>;
      choose: () => Promise<import("./FolderReader").ReaderState | null>;
      switchFolder?: (folder: string) => Promise<import("./FolderReader").ReaderState>;
      forget?: (folder: string) => Promise<import("./FolderReader").ReaderState>;
      list: (directory: string) => Promise<import("./FolderReader").ReaderEntry[]>;
      // Names and modified times (ms) of study files in a linked folder. Never contents.
      scan?: (folder: string) => Promise<import("./folder-notice").FolderEntry[]>;
      // Reads one study file by name, only after the learner presses Import.
      readStudyFile?: (folder: string, name: string) => Promise<string>;
      open: (path: string) => Promise<import("./FolderReader").ReaderState>;
      read: (path: string) => Promise<string>;
      onOpen: (callback: () => void) => () => void;
      onError: (callback: (message: string) => void) => () => void;
    };
    requests?: {
      take: () => Promise<unknown[]>;
      receipt: (id: string, receipt: import("./agent-requests").Receipt | import("./agent-reading").ReadingReceipt | import("./agent-sources").SourceReceipt | import("./agent-question-corrections").QuestionDraftReadReceipt | import("./agent-backup-import").BackupImportReceipt | { ok: true; kind: "collections"; collections: import("./agent-backup-import").CollectionSummary[] }) => Promise<void>;
      onRequest: (callback: () => void) => () => void;
    };
    board?: {
      /** Finds the words in a picture on this device. */
      readPicture?: (picture: Blob) => Promise<NonNullable<import("./board/model").PictureData["lines"]>>;
      /** Boards kept in step through a folder the learner chose. */
      shared?: import("./board/sync").SharedFolder;
    };
    ready: () => Promise<void>;
    info: () => Promise<{ globalCapture: boolean; shortcutAvailable: boolean }>;
    setGlobalCapture: (
      enabled: boolean,
    ) => Promise<{ globalCapture: boolean; shortcutAvailable: boolean }>;
    revealData: () => Promise<void>;
    /** Bytes free on the disk that holds the library, or null when the system won't say. */
    freeSpace?: () => Promise<number | null>;
    onCapture: (callback: () => void) => () => void;
    /** The menu's "Close tab". */
    onCloseTab?: (callback: () => void) => () => void;
    onFile: (
      callback: (file: { name: string; bytes: Uint8Array }) => void,
    ) => () => void;
  };
}
