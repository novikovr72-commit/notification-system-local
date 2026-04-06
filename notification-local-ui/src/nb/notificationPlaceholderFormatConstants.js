/** Опции форматирования плейсхолдеров канала (NB), согласованы с рантаймом employees-backend. */

export const NB_PLACEHOLDER_VALUE_TYPE_OPTIONS = [
  { value: "text", label: "Текст" },
  { value: "number", label: "Число" },
  { value: "boolean", label: "Булево" },
  { value: "date", label: "Дата" },
  { value: "datetime", label: "Дата/время" }
];

export const NB_PLACEHOLDER_DISPLAY_FORMAT_OPTIONS = {
  text: [
    { value: "", label: "Без формата" },
    { value: "@", label: "Текст (@)" }
  ],
  number: [
    { value: "0", label: "Целое (0)" },
    { value: "0.0", label: "С 1 знаком (0.0)" },
    { value: "0.00", label: "С 2 знаками (0.00)" },
    { value: "0.000", label: "С 3 знаками (0.000)" },
    { value: "#,##0.00", label: "Разделитель тысяч (#,##0.00)" }
  ],
  boolean: [{ value: "", label: "Без формата" }],
  date: [
    { value: "ДД.ММ.ГГГГ", label: "ДД.ММ.ГГГГ" },
    { value: "YYYY-MM-DD", label: "YYYY-MM-DD" }
  ],
  datetime: [
    { value: "ДД.ММ.ГГГГ чч:мм:сс", label: "ДД.ММ.ГГГГ чч:мм:сс" },
    { value: "YYYY-MM-DD HH:mm:ss", label: "YYYY-MM-DD HH:mm:ss" }
  ]
};

export const NB_PLACEHOLDER_HORIZ_ALIGN_OPTIONS = [
  { value: "СЛЕВА", label: "Слева" },
  { value: "ЦЕНТР", label: "По центру" },
  { value: "СПРАВА", label: "Справа" }
];

export const NB_PLACEHOLDER_VERT_ALIGN_OPTIONS = [
  { value: "ВЕРХ", label: "Сверху" },
  { value: "СЕРЕДИНА", label: "По центру" },
  { value: "НИЗ", label: "Снизу" }
];

export function nbPlaceholderFormatOptionsForType(valueType) {
  const t = String(valueType ?? "text").trim().toLowerCase() || "text";
  return NB_PLACEHOLDER_DISPLAY_FORMAT_OPTIONS[t] ?? NB_PLACEHOLDER_DISPLAY_FORMAT_OPTIONS.text;
}
