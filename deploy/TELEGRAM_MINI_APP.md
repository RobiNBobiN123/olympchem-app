# Запуск «ОлимпХимия» как Telegram Mini App (для iPhone и Android)

Платформа уже адаптирована под Telegram Mini App:
- автоматический подгон под «чёлку» (Dynamic Island) и нижнюю полосу Home Indicator на iPhone;
- блокировка случайного свайпа вниз при решении задач и системная кнопка «Назад» в уроках;
- привязка устройства по Telegram ID (очистка кэша Safari/Telegram на iPhone не съедает слоты устройств);
- резервное сохранение сессии в `Telegram CloudStorage` и тактильный отклик (`HapticFeedback`) при проверке ответов;
- автоподстановка имени и `@username` при входе по ключу.

---

## 1. Настройка бота и ссылки в `@BotFather`

1. Откройте **[@BotFather](https://t.me/BotFather)** в Telegram и создайте бота (если его ещё нет):
   - Отправьте `/newbot`
   - Введите отображаемое имя (например, `ОлимпХимия`)
   - Введите username (должен заканчиваться на `bot`, например `olimpchem_bot`)

2. Привяжите **кнопку меню** (открывает приложение в 1 клик прямо из чата с ботом):
   - Отправьте `/setmenubutton`
   - Выберите вашего бота
   - Отправьте URL сервера:
     ```
     https://moderately-modern-wasp.cloudpub.ru
     ```
   - Отправьте название кнопки, например: `Открыть курс`

3. Создайте **прямую ссылку на Mini App** (удобно отправлять ученикам и закреплять в канале):
   - Отправьте `/newapp`
   - Выберите вашего бота
   - Укажите название (`ОлимпХимия`), короткое описание и загрузите квадратную иконку `640×360` (Telegram попросит картинку)
   - На шаге **Web App URL** отправьте:
     ```
     https://moderately-modern-wasp.cloudpub.ru
     ```
   - На шаге **Short name** задайте короткое имя латиницей (например, `app` или `chem`)
   - В ответ `@BotFather` выдаст постоянную ссылку вида:
     ```
     https://t.me/olimpchem_bot/app
     ```

> Совет для пользователей **iPhone**: открыв Mini App внутри Telegram, можно нажать **«⋯»** в правом верхнем углу окна и выбрать **«Добавить на экран "Домой"»** (Add to Home Screen) — приложение появится на рабочем столе iPhone как отдельная иконка и будет открываться напрямую в полноэкранном Mini App.

---

## 2. Обновление кода на GitHub и VPS

Из обычного PowerShell в корне проекта отправьте изменения в GitHub:
```powershell
git push origin main
```

На VPS в VNC-консоли выполните команды **строго по одной строке** (без `&&`):
```bash
cd /root/olympchem-app
git pull
cd /root/olympchem-app/web
npm run build
rm -rf /opt/olympchem/dist /opt/olympchem/server
cp -r dist /opt/olympchem/dist
cp -r server /opt/olympchem/server
systemctl restart olympchem
```

После перезапуска проверьте на iPhone открытие ссылки `https://t.me/<ваш_бот>/<short_name>`: на экране входа появится бейдж `Telegram Mini App · iPhone`, и блок ручного ввода адреса VPS будет скрыт.
