declare namespace chrome {
  namespace runtime {
    type MessageSender = {
      tab?: tabs.Tab;
    };

    const lastError: { message?: string } | undefined;
    const id: string | undefined;

    const onInstalled: {
      addListener(callback: () => void): void;
    };

    const onMessage: {
      addListener(
        callback: (
          message: unknown,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
    };

    function sendMessage(message: unknown, callback?: (response?: unknown) => void): void;
  }

  namespace action {
    function setBadgeText(details: { tabId?: number; text: string }): Promise<void>;
    function setBadgeBackgroundColor(details: { tabId?: number; color: string }): Promise<void>;
  }

  namespace storage {
    type StorageValues = Record<string, unknown>;

    interface StorageArea {
      get(keys?: string | string[] | StorageValues | null): Promise<StorageValues>;
      set(items: StorageValues): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    }

    const local: StorageArea;
    const session: StorageArea;
  }

  namespace scripting {
    function executeScript(details: {
      target: { tabId: number; allFrames?: boolean };
      files: string[];
    }): Promise<unknown[]>;
  }

  namespace tabs {
    type Tab = {
      id?: number;
      url?: string;
    };

    const onRemoved: {
      addListener(callback: (tabId: number) => void): void;
    };

    const onUpdated: {
      addListener(callback: (tabId: number, changeInfo: { status?: string }) => void): void;
    };

    function query(queryInfo: { active?: boolean; currentWindow?: boolean }): Promise<Tab[]>;
    function sendMessage(tabId: number, message: unknown): Promise<unknown>;
  }
}
