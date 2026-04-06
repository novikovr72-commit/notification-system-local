import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useDatabaseUi } from "./DatabaseUiContext.jsx";

export const NB_SIDEBAR_SECTIONS_AS_MENU_STORAGE_KEY = "nb.sidebarSectionsAsMenu";

function readSectionsAsMenuFromStorage() {
  try {
    const v = window.localStorage.getItem(NB_SIDEBAR_SECTIONS_AS_MENU_STORAGE_KEY);
    return v === "1" || String(v).toLowerCase() === "true";
  } catch {
    return false;
  }
}

const NbSidebarSectionsMenuContext = createContext(null);

export function NbSidebarSectionsMenuProvider({ children }) {
  const { bootstrapLoaded, sidebarSectionsAsMenu: bootSidebarMenu } = useDatabaseUi();
  const [sectionsAsMenu, setSectionsAsMenuState] = useState(() => readSectionsAsMenuFromStorage());

  const setSectionsAsMenu = useCallback((next) => {
    const b = Boolean(next);
    setSectionsAsMenuState(b);
    try {
      window.localStorage.setItem(NB_SIDEBAR_SECTIONS_AS_MENU_STORAGE_KEY, b ? "1" : "0");
    } catch {
      //
    }
  }, []);

  useEffect(() => {
    if (!bootstrapLoaded) {
      return;
    }
    const fromServer = bootSidebarMenu === true;
    setSectionsAsMenuState(fromServer);
    try {
      window.localStorage.setItem(
        NB_SIDEBAR_SECTIONS_AS_MENU_STORAGE_KEY,
        fromServer ? "1" : "0"
      );
    } catch {
      //
    }
  }, [bootstrapLoaded, bootSidebarMenu]);

  const value = useMemo(() => ({ sectionsAsMenu, setSectionsAsMenu }), [sectionsAsMenu, setSectionsAsMenu]);

  return (
    <NbSidebarSectionsMenuContext.Provider value={value}>{children}</NbSidebarSectionsMenuContext.Provider>
  );
}

export function useNbSidebarSectionsMenu() {
  const ctx = useContext(NbSidebarSectionsMenuContext);
  if (!ctx) {
    throw new Error("useNbSidebarSectionsMenu must be used within NbSidebarSectionsMenuProvider");
  }
  return ctx;
}
