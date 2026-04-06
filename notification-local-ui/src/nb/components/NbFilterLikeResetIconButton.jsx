import Icon from "@nlmk/ds-2.0/Icon";

/**
 * Как кнопка сброса в DS FilterInput: IconCloseOutlined24, контейнер 40×40.
 */
export default function NbFilterLikeResetIconButton({ className = "", ...props }) {
  return (
    <button
      type="button"
      data-ui-input-reset-icon
      className={`nb-card-header-reset-like-filter${className ? ` ${className}` : ""}`}
      {...props}
    >
      <Icon htmlColor="var(--steel-70)" containerSize={24} name="IconCloseOutlined24" />
    </button>
  );
}
