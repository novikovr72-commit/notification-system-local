import { Box, Drawer, Icon, Themes, Typography, useThemeSwitcher } from "@nlmk/ds-2.0";
import { useLayoutEffect } from "react";

const CONSULTATION_DRAWER_WIDTH_PX = Math.round(380 * 1.3);

/**
 * Подменю в стиле MUI Drawer + Paper elevation 16: заголовок и список разделов как на боковой панели.
 */
export default function NbConsultationDrawer({ open, onClose, sections, currentPath, onNavigate }) {
  const { theme } = useThemeSwitcher();
  const isDark = theme === Themes.DARK;

  useLayoutEffect(() => {
    const el = document.querySelector(".nb-app-sidebar");
    if (!el || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const apply = () => {
      const w = el.getBoundingClientRect().width;
      document.documentElement.style.setProperty(
        "--nb-consultation-drawer-sidebar-offset",
        `${Math.max(0, Math.round(w))}px`
      );
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.setProperty("--nb-consultation-drawer-sidebar-offset", "64px");
    };
  }, []);

  const handleRowClick = (path, disabled) => {
    if (disabled) {
      return;
    }
    onNavigate(path);
  };

  const innerClass =
    "nb-constructor-drawer-inner" + (isDark ? " nb-constructor-drawer-inner--dark" : "");

  return (
    <Drawer
      isOpen={open}
      onClose={onClose}
      position="left"
      width={CONSULTATION_DRAWER_WIDTH_PX}
      className={
        "nb-consultation-drawer-paper MuiPaper-root MuiDrawer-paper MuiDrawer-paperAnchorLeft MuiPaper-elevation16 jss148 jss149 jss155"
      }
      overlayClassName="nb-consultation-drawer-overlay"
      isViewCloseButton
    >
      <Box className={innerClass}>
        <div className="nb-constructor-drawer-header">
          <Typography variant="Heading3" id="nb-consultation-drawer-title" className="nb-constructor-drawer-title">
            Конструктор Уведомлений
          </Typography>
        </div>
        <nav className="nb-constructor-drawer-sections" aria-label="Разделы конструктора">
          {sections.map((s) => {
            const active = currentPath === s.path;
            const rowClass =
              "nb-constructor-drawer-nav-row" +
              (active ? " nb-constructor-drawer-nav-row--active" : "") +
              (s.disabled ? " nb-constructor-drawer-nav-row--disabled" : "");
            return (
              <button
                key={s.path}
                type="button"
                className={rowClass}
                disabled={s.disabled}
                onClick={() => handleRowClick(s.path, s.disabled)}
              >
                <span className="nb-constructor-drawer-nav-row-icon" aria-hidden>
                  <Icon
                    name={s.icon}
                    containerSize={24}
                    htmlColor={active ? "var(--primary-blue-60, #167ffb)" : "var(--steel-70)"}
                  />
                </span>
                <Typography variant="Body1-Medium" className="nb-constructor-drawer-nav-label">
                  {s.label}
                </Typography>
              </button>
            );
          })}
        </nav>
      </Box>
    </Drawer>
  );
}
