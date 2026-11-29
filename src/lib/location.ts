import { z } from "zod";
export const pointSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
});
export type LocationPoint = z.infer<typeof pointSchema>;
export type LocationOption = LocationPoint & {
  id: string;
  name: string;
  address: string;
};
export const locationText = {
  choose: "Выбрать на карте",
  view: "На карте",
  title: "Место на карте",
  apply: "Использовать эту точку",
  close: "Отмена",
  searching: "Ищем места…",
  empty: "Ничего не найдено. Уточните город или введите место вручную.",
  failed: "Поиск недоступен. Можно ввести место и адрес вручную.",
  mapFailed: "Карта недоступна. Проверьте соединение и повторите попытку.",
  reverseFailed:
    "Адрес точки не найден. Координаты сохранятся; адрес можно ввести вручную.",
  mapHint: "Нажмите на карту или переместите метку, затем подтвердите точку.",
  replace: "Заменить введённый адрес адресом выбранного места?",
  loading: "Загружаем карту…",
  reverse: "Определяем адрес…",
  stale: "Адрес изменён. Уточните точку на карте, если нужно точное место.",
  attribution: "Поиск: Geoapify · © OpenStreetMap contributors",
  session: "Сессия истекла. Сохраните черновик и войдите снова.",
  retry: "Повторить попытку",
} as const;
export function coordinateFields(point: LocationPoint | null) {
  return {
    latitude: point ? point.latitude.toFixed(6) : "",
    longitude: point ? point.longitude.toFixed(6) : "",
  };
}
export function fieldPoint(fields: {
  latitude: string;
  longitude: string;
}): LocationPoint | null {
  if (!fields.latitude || !fields.longitude) return null;
  const value = pointSchema.safeParse({
    latitude: Number(fields.latitude),
    longitude: Number(fields.longitude),
  });
  return value.success ? value.data : null;
}
