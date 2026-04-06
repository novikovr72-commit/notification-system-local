import { Box, Button, Typography } from "@nlmk/ds-2.0";
import { useNavigate } from "react-router-dom";
import { useDatabaseUi } from "./nb/contexts/DatabaseUiContext.jsx";

const BLOCK_MSG =
  "Для просмотра страницы «Типы событий» в разделе «Настройка сервиса» установите параметр «Справочник типов событий» в значение «Внутренний справочник».";

/** Доступ к конструктору типов событий только при внутреннем справочнике (см. bootstrap eventTypesCatalogInternal). */
export default function EventTypesCatalogGate({ children }) {
  const { eventTypesCatalogInternal } = useDatabaseUi();
  const navigate = useNavigate();

  if (!eventTypesCatalogInternal) {
    return (
      <Box style={{ padding: 24, maxWidth: 640, boxSizing: "border-box" }}>
        <Typography variant="Body1">{BLOCK_MSG}</Typography>
        <Button
          type="button"
          style={{ marginTop: 16 }}
          variant="secondary"
          color="brand"
          size="m"
          onClick={() => navigate("/settings")}
        >
          Перейти в настройки
        </Button>
      </Box>
    );
  }
  return children;
}
