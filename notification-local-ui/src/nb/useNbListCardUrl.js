import { useCallback, useEffect, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";

export const NB_LIST_CARD_NEW_SEGMENT = "new";

/**
 * Синхронизация HashRouter с открытой карточкой: :cardId? в маршруте страницы.
 */
export function useNbListCardUrl({ listPath, fetchAndOpenCardById, onOpenNew, onUrlCleared }) {
  const params = useParams();
  const cardIdRaw = params.cardId;
  const cardId = useMemo(() => {
    if (cardIdRaw == null || cardIdRaw === "") {
      return undefined;
    }
    return decodeURIComponent(String(cardIdRaw));
  }, [cardIdRaw]);

  const navigate = useNavigate();

  useEffect(() => {
    if (!cardId) {
      onUrlCleared();
      return;
    }
    if (cardId === NB_LIST_CARD_NEW_SEGMENT) {
      onOpenNew();
      return;
    }
    void fetchAndOpenCardById(cardId);
  }, [cardId, fetchAndOpenCardById, onOpenNew, onUrlCleared]);

  const navigateToList = useCallback(() => {
    navigate(listPath, { replace: true });
  }, [listPath, navigate]);

  const navigateToNew = useCallback(() => {
    navigate(`${listPath}/${NB_LIST_CARD_NEW_SEGMENT}`, { replace: false });
  }, [listPath, navigate]);

  const navigateToId = useCallback(
    (id) => {
      const s = String(id ?? "").trim();
      if (!s) {
        navigate(listPath, { replace: true });
        return;
      }
      navigate(`${listPath}/${encodeURIComponent(s)}`, { replace: false });
    },
    [listPath, navigate]
  );

  const replaceWithId = useCallback(
    (id) => {
      const s = String(id ?? "").trim();
      if (!s) {
        return;
      }
      navigate(`${listPath}/${encodeURIComponent(s)}`, { replace: true });
    },
    [listPath, navigate]
  );

  return { cardId, navigateToList, navigateToNew, navigateToId, replaceWithId };
}
