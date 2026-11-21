# Vanish: Disappearing Class Chat

Vanish is a mobile chat app for the class network. Every message disappears
30 seconds after the relay receives it, on every phone that got it. All apps
connect to one shared relay, so the whole class talks in one room
("CS CHAT ROOM").

Author: Sawaira Waheed

## Platform

- **Framework:** React Native (TypeScript). The exact version is in `package.json`.
- **Target:** Android. Tested on a physical Android phone. iOS was not built or tested.
- **Development machine:** Windows, using Visual Studio Code and Android Studio.

## Relay address

| | |
|---|---|
| **Relay URL** | `wss://vanish-relay-sawaira.bonto.page/ws` |
| **Protocol** | Vanish Relay Protocol v1 (`"protocol": 1`), including the `presence` message |
| **Protocol document** | [`PROTOCOL.md`](https://github.com/Sawaira-Waheed/vanish-relay/blob/main/PROTOCOL.md) |
| **Relay source code** | https://github.com/Sawaira-Waheed/vanish-relay |

The relay is a small Node.js WebSocket server hosted on Bonto's free tier. It
sleeps when idle, so the first connection after a pause can take up to a
minute. The relay keeps messages in memory only and deletes each one 30 seconds
after it is sent.

To connect to a different relay, change this line near the top of `App.tsx` and
rebuild:

```tsx
const RELAY_URL = 'wss://vanish-relay-sawaira.bonto.page/ws';
```

## How to build and run

### Requirements

- Node.js (LTS)
- JDK 17
- Android Studio with the Android SDK and an emulator, or an Android phone with
  USB debugging turned on
- The `ANDROID_HOME` environment variable set to your Android SDK folder

### Steps

1. Install the packages:

   ```
   npm install
   ```

2. Create `android/local.properties` with your SDK path. This file is not
   committed, because it is different on every computer:

   ```
   sdk.dir=C:/path/to/your/Android/Sdk
   ```

3. Start an emulator in Android Studio, or connect your phone and check it
   shows up:

   ```
   adb devices
   ```

4. Start Metro in one terminal and leave it running:

   ```
   npx react-native start
   ```

5. In a second terminal, build and install the app:

   ```
   npx react-native run-android
   ```

6. Type a display name and press **Join**. The header should say
   **Connected to relay**.

### Build an APK that runs without a cable

```
cd android
.\gradlew.bat assembleRelease
```

The APK is created at
`android/app/build/outputs/apk/release/app-release.apk`. Copy it to the phone and
open it to install.

To install it on a connected phone:

```
adb install -r app/build/outputs/apk/release/app-release.apk
```

A built APK contains the code from the time it was built. After changing the
code, build and install it again.

### Run the relay on your own computer (optional, for testing)

```
git clone https://github.com/Sawaira-Waheed/vanish-relay
cd vanish-relay
npm install
node server.js
```

Then set `RELAY_URL` to `ws://10.0.2.2:8080/ws` for the Android emulator, or to
`ws://<your-computer-ip>:8080/ws` for a phone on the same Wi-Fi. A phone using a
plain `ws://` address may also need `android:usesCleartextTraffic="true"` in
`AndroidManifest.xml`. This is for development only.

## How to use the app

1. Enter a display name and press **Join**.
2. The header shows how many people are online and their names. Your own name
   is marked "(you)". The list updates when someone joins or leaves.
3. Type a message and press **Send**. It appears for everyone connected, with a
   countdown starting at about 30 seconds.
4. When the countdown reaches zero, the message is removed.
5. With no connection, a sent message shows "Queued, waiting for connection".It is sent when the connection returns, unless its 30 seconds have already run out. In that case it is dropped and never sent.

## How it works

- **Countdown:** the relay sets `sent_at` and `expires_at`. When the app joins,
  the relay sends `server_time`, and the app calculates how far the phone's clock
  is from the relay's clock. The countdown uses `expires_at` corrected by that
  difference, so a phone with a wrong clock still shows the right time left.
- **Expiry:** a message is removed when the relay sends `expired`, or when its
  `expires_at` passes on the phone, whichever comes first.
- **Offline queue:** messages written without a connection wait in a queue and
  keep their original 30-second limit from the time they were written.
- **Duplicates:** the app keeps a set of message IDs it has already handled and
  ignores repeats. The relay also ignores an ID it still holds.
- **Heartbeat and reconnect:** the app sends `ping` every 15 seconds. If no
  `pong` arrives for 30 seconds, it reconnects, waiting 1, 2, 4, then 8 seconds
  between attempts.
  - **Online members:** whenever someone joins or leaves, the relay sends every
  app a `presence` message with the number of people online and their names.
  The app shows the count and a chip for each name in the header, with "(you)"
  on your own chip. It shows up to 8 names and then "+N more". When the
  connection drops, the list is cleared until the app reconnects.

## Known limitations

- **No phone storage yet:** messages and the offline queue are kept in memory
  only. Nothing is written to the phone's storage, so nothing needs deleting
  there, but a queued message is lost if the app is closed before it is sent.
- **Screenshots and copying:** the app cannot stop someone from taking a
  screenshot or copying the text before it vanishes.
- **A phone that is off:** a message cannot be removed from a phone that is
  switched off. It is only removed when the app runs again, and the app does not
  keep messages after it closes.
- **The relay's memory:** the relay holds each message in memory until it
  expires. Whoever runs the relay can read that memory while the message exists.
- **No access control:** anyone with the relay address can join the room.
- **Free hosting:** the relay sleeps when idle and may be slow to wake.
- **Online list:** the relay only notices that someone has left when their
  connection closes. If a phone loses its network without closing the
  connection, its name can stay in the list for a while. Two people with the
  same display name appear twice.
- **Names are visible:** everyone in the room can see the display names of the
  people who are online.

## Libraries and AI tools

- React Native and its default template
- `ws` (Node.js WebSocket library, used by the relay)
- Claude (Anthropic) was used to help write the first version of `App.tsx` and
  the relay `server.js`, and to help fix build errors. 

I have read and can explain the code I submitted.

## Repository layout

```
App.tsx        the whole app: join screen, chat screen, relay connection
index.js       React Native entry point
android/       Android project files
package.json   dependencies and scripts
```