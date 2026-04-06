import { OptionItem, SimpleSelect } from "@nlmk/ds-2.0";

/**
 * Выпадающий список в стиле DS SimpleSelect (SimpleSelect-module__select), как на claims.
 */
export default function NbSimpleSelect({
  label,
  value,
  onChange,
  options,
  disabled = false,
  size = "m",
  className,
  style,
  placeholder,
  withPortal = true,
  portalContainerId = "root",
  /** Доп. класс на каждый OptionItem (меню в portal — для высоты строк и переноса текста). */
  optionItemClassName,
  ...rest
}) {
  const normalizedValue = value === undefined || value === null ? "" : String(value);

  return (
    <SimpleSelect
      label={label}
      value={normalizedValue}
      onChange={(v) => onChange(v === undefined || v === null ? "" : String(v))}
      disabled={disabled}
      size={size}
      placeholder={placeholder}
      className={className}
      style={style}
      withPortal={withPortal}
      portalContainerId={portalContainerId}
      {...rest}
    >
      {options.map((o) => (
        <OptionItem
          key={String(o.value ?? "")}
          value={String(o.value ?? "")}
          label={o.label != null ? o.label : String(o.value ?? "")}
          className={optionItemClassName}
        >
          {o.label != null ? o.label : String(o.value ?? "")}
        </OptionItem>
      ))}
    </SimpleSelect>
  );
}
