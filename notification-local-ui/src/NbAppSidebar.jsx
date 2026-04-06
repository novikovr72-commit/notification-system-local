import { Sidebar, Themes, useThemeSwitcher } from "@nlmk/ds-2.0";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useDatabaseUi } from "./nb/contexts/DatabaseUiContext.jsx";
import NbConsultationDrawer from "./NbConsultationDrawer.jsx";
import { nbConstructorPathForSidebar } from "./nb/constructorListPaths.js";
import { buildNbMainNavSections } from "./nbMainNavSections.js";
import { useNbSidebarSectionsMenu } from "./nb/contexts/NbSidebarSectionsMenuContext.jsx";

const ITEM_POS = "top";
/** Первые 9 пунктов навигации (до «Мониторинг событий») — в выезжающей панели в режиме «меню». */
const SIDEBAR_MAIN_NAV_MENU_SLICE_COUNT = 9;
/** Фиктивный path: маршрута нет, подсветка «текущей страницы» не цепляется */
const SECTIONS_MENU_SIDEBAR_PATH = "/__nb-sections-menu__";

/**
 * Вертикальный сайдбар NLMK DS (сворачивание/разворачивание — как на корпоративных витринах).
 * Пункты ведут по маршрутам HashRouter; листовые пункты вызывают navigate через onClick.
 *
 * Пункт темы должен быть прямым child Sidebar.MenuItem: DS отфильтровывает потомков только по componentType.
 */
export default function NbAppSidebar({ featuresUnlocked }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { eventTypesCatalogInternal } = useDatabaseUi();
  const { sectionsAsMenu } = useNbSidebarSectionsMenu();
  const { theme, toggleTheme } = useThemeSwitcher();
  const isDark = theme === Themes.DARK;
  const [sectionsMenuDrawerOpen, setSectionsMenuDrawerOpen] = useState(false);
  const go = (path) => () => {
    navigate(path);
  };

  const mainNavSections = useMemo(
    () => buildNbMainNavSections({ featuresUnlocked, eventTypesCatalogInternal }),
    [featuresUnlocked, eventTypesCatalogInternal]
  );
  const mainNavSectionsMenuPanel = useMemo(
    () => mainNavSections.slice(0, SIDEBAR_MAIN_NAV_MENU_SLICE_COUNT),
    [mainNavSections]
  );
  const mainNavSectionsTailAfterMenu = useMemo(
    () => mainNavSections.slice(SIDEBAR_MAIN_NAV_MENU_SLICE_COUNT),
    [mainNavSections]
  );
  const sidebarPath = useMemo(() => nbConstructorPathForSidebar(pathname), [pathname]);

  const navigateAndCloseConstructorDrawer = useCallback(
    (path) => {
      navigate(path);
      queueMicrotask(() => {
        document.querySelector("[data-ui-drawer-close-button]")?.click();
      });
    },
    [navigate]
  );

  /** Закрытие только через клик по кнопке DS Drawer — иначе isOpen=false сразу и панель исчезает без анимации. */
  const toggleSectionsMenuDrawer = useCallback(() => {
    setSectionsMenuDrawerOpen((wasOpen) => {
      if (!wasOpen) {
        return true;
      }
      queueMicrotask(() => {
        const btn = document.querySelector("[data-ui-drawer-close-button]");
        if (btn) {
          btn.click();
        } else {
          setSectionsMenuDrawerOpen(false);
        }
      });
      return wasOpen;
    });
  }, []);

  useEffect(() => {
    if (!sectionsAsMenu) {
      setSectionsMenuDrawerOpen(false);
    }
  }, [sectionsAsMenu]);

  return (
    <>
    <Sidebar
      className="nb-app-sidebar"
      currentPath={sidebarPath}
      allowFavorites={false}
      isShowUserControl={false}
      systemName="Notification Builder"
      overlay={false}
    >
      {sectionsAsMenu
        ? [
            <Sidebar.MenuItem
              key={SECTIONS_MENU_SIDEBAR_PATH}
              position={ITEM_POS}
              label="Конструктор уведомлений"
              path={SECTIONS_MENU_SIDEBAR_PATH}
              icon="IconMenuBurgerOutlined32"
              keepExpandedOnClick
              onClick={toggleSectionsMenuDrawer}
            />,
            ...mainNavSectionsTailAfterMenu.map((s) => (
              <Sidebar.MenuItem
                key={s.path}
                position={ITEM_POS}
                label={s.label}
                path={s.path}
                icon={s.icon}
                disabled={s.disabled}
                onClick={go(s.path)}
              />
            ))
          ]
        : mainNavSections.map((s) => (
            <Sidebar.MenuItem
              key={s.path}
              position={ITEM_POS}
              label={s.label}
              path={s.path}
              icon={s.icon}
              disabled={s.disabled}
              onClick={go(s.path)}
            />
          ))}
      <Sidebar.MenuItem
        position="bottom"
        label={isDark ? "Светлая тема" : "Тёмная тема"}
        path="/__nb-theme-toggle__"
        icon={isDark ? "IconDarkModeFilled32" : "IconDarkModeOutlined32"}
        onClick={toggleTheme}
      />
    </Sidebar>
    <NbConsultationDrawer
      open={sectionsMenuDrawerOpen}
      onClose={() => setSectionsMenuDrawerOpen(false)}
      sections={sectionsAsMenu ? mainNavSectionsMenuPanel : mainNavSections}
      currentPath={sidebarPath}
      onNavigate={navigateAndCloseConstructorDrawer}
    />
    </>
  );
}
