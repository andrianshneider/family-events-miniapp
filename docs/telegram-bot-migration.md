# Meetmallow: адрес и замена Telegram-бота

Основной публичный адрес: https://meetmallow-miniapp.vercel.app. Staging сохраняет https://family-events-staging.vercel.app. Новый бот: @meetmallow_bot. Репозиторий и существующий Vercel project ID сохраняются; рабочая ветка — main.

Telegram OIDC redirect URI для каждого окружения: `<APP_URL>/api/auth/telegram/callback`; Trusted Origin — соответствующий APP_URL. В BotFather Main Mini App указывает на основной адрес. Username, bot token и OIDC client ID/secret переключаются согласованно. Секреты хранятся только в игнорируемых локальных файлах и серверных переменных окружений.

Перед переключением остановить единственный scheduler, отключить webhook предыдущего бота без удаления pending updates, дождаться окончания текущих worker leases. Сбросить разрешения telegram_channels в unknown и отменить незавершённые уведомления, подключения и OIDC transactions одной транзакцией. Пользователи, Telegram user IDs, события, RSVP, подарки, брони и серверные сессии сохраняются. Подписки конкретных событий сохраняют предпочтения, но отправка невозможна до нового разрешения писать от нового бота.

Worker игнорирует payload записей inbox с bot_id, отличным от текущего TELEGRAM_BOT_TOKEN: старые updates завершаются без предоставления разрешений или изменения состояния нового бота. Эту защиту проверяет tests/telegram-bot-switch.test.ts.

Развернуть проверенную main с новым окружением в Production и staging; зарегистрировать webhook нового бота, установить согласованную иконку и меню, перенаправить единственный scheduler на новый основной адрес. Старый публичный адрес перенаправить на новый после проверки входа. Не запускать второй scheduler. Уведомления требуют повторного подключения к @meetmallow_bot. Проверять реальные пользовательские сообщения только с разрешения получателя.

## Проверка перехода 29 ноября 2026

Оба окружения опубликованы из `3bf3567` (main). Production: `dpl_8JS1tDkei8Pp5WwooS4tPkcvqVDt`; staging: `dpl_4Ukw62JpzPxQLhgQzPzfRXjDUf7p`. 118 тестов, проверка чистых миграций/RLS, типов, lint, production build и browser secret scan прошли; GitHub CI 46258384407 success. На обоих кандидатах прошёл синтетический Create → Share → RSVP → Wishlist → Reservation с Storage, ownership, refresh и очисткой fixtures.

Сброс разрешений отдельно подтверждён пользователем: 2 канала переведены в unknown; ожидающих уведомлений для отмены не было. Сохранились 3 пользователя, 11 событий, 10 подарков, 12 RSVP и 5 reservations. Токен старого бота возвращает Telegram 401: удалить его webhook этим токеном невозможно. Новый webhook использует независимый секрет; прежний секрет отвергается обоими новыми окружениями. Pending updates нового бота: 0; ошибок webhook при проверке нет.

Публичные страницы/manifest/icons, новый client ID, PKCE/state/nonce и точные callback для обоих адресов проверены; Telegram открывает страницу авторизации. Реальный вход владельца через новый бот/OIDC и повторное подключение уведомлений остаются ручной проверкой. Тестовые Telegram-сообщения не отправлялись. Старый основной адрес перенаправляет на новый с 307.

Vercel запрещает назначать Production Branch main как Preview Domain: старая привязка staging к infrastructure-foundation удалена, проверенная Preview-сборка main назначена вручную. После будущего Production promote проверять привязку staging и при необходимости повторно назначать проверенную Preview-сборку; не допускать подмены staging конфигурацией Production.
