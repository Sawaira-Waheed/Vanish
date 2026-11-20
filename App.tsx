import React, {useEffect, useRef, useState} from 'react';
import {
  FlatList,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

// Class relay. For a relay on your own laptop use ws://10.0.2.2:8080/ws (emulator)
// or ws://<your-laptop-ip>:8080/ws (phone on the same Wi-Fi).
const RELAY_URL = 'wss://vanish-relay-sawaira.bonto.page/ws';
const PROTOCOL = 1;
const LIFETIME_MS = 30000;
const TICK_MS = 500;
const PING_EVERY_MS = 15000;
const PONG_TIMEOUT_MS = 30000;
const BACKOFF_MS = [1000, 2000, 4000, 8000];
const MAX_CHIPS = 8; // how many names to show before "+N more"

const makeId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const DEVICE_ID = makeId();

type Message = {
  id: string;
  sender: string;
  text: string;
  expiresAt: number; // phone clock time (ms) when the message is removed
  status: 'queued' | 'sent';
};

function GlassPanel({style, children}: {style?: object; children: React.ReactNode}) {
  return (
    <View style={[styles.panel, style]}>
      <View style={styles.gloss} pointerEvents="none" />
      {children}
    </View>
  );
}

function JoinScreen({onJoin}: {onJoin: (name: string) => void}) {
  const [name, setName] = useState('');

  const handleJoin = () => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return;
    }
    onJoin(trimmed);
  };

  return (
    <View style={styles.center}>
      <GlassPanel style={styles.joinPanel}>
        <Text style={styles.brand}>VANISH</Text>
        <Text style={styles.subtitle}>Enter your display name</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Sawaira"
          placeholderTextColor="#6b7280"
          value={name}
          onChangeText={setName}
          onSubmitEditing={handleJoin}
          returnKeyType="done"
        />
        <TouchableOpacity style={styles.button} onPress={handleJoin}>
          <Text style={styles.buttonText}>Join</Text>
        </TouchableOpacity>
      </GlassPanel>
    </View>
  );
}

function ChatScreen({userName}: {userName: string}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [now, setNow] = useState(Date.now());
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState('');
  const [members, setMembers] = useState<string[]>([]); // who is online

  const socketRef = useRef<WebSocket | null>(null);
  const joinedRef = useRef(false);
  const offsetRef = useRef(0); // relay clock minus phone clock
  const seenRef = useRef<Set<string>>(new Set());
  const queueRef = useRef<Message[]>([]);
  const lastPongRef = useRef(0);
  const retryRef = useRef(0);
  const stoppedRef = useRef(false);

  const rawSend = (obj: object): boolean => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  };

  const removeMessage = (id: string) => {
    setMessages(prev => prev.filter(m => m.id !== id));
    queueRef.current = queueRef.current.filter(m => m.id !== id);
  };

  const onRelayMessage = (msg: any) => {
    const expiresAt = msg.expires_at - offsetRef.current;

    if (seenRef.current.has(msg.id)) {
      // Our own message echoed back: keep it, take the relay's expiry
      setMessages(prev =>
        prev.map(m => (m.id === msg.id ? {...m, expiresAt} : m)),
      );
      return;
    }

    seenRef.current.add(msg.id);
    if (expiresAt <= Date.now()) {
      return;
    }
    setMessages(prev => [
      ...prev,
      {id: msg.id, sender: msg.sender, text: msg.text, expiresAt, status: 'sent'},
    ]);
  };

  const flushQueue = () => {
    const current = Date.now();
    const remaining: Message[] = [];
    const sentIds = new Set<string>();

    for (const m of queueRef.current) {
      if (m.expiresAt <= current) {
        continue; // waited too long: dropped, never sent
      }
      if (rawSend({type: 'message', id: m.id, sender: m.sender, text: m.text})) {
        sentIds.add(m.id);
      } else {
        remaining.push(m);
      }
    }

    queueRef.current = remaining;
    if (sentIds.size > 0) {
      setMessages(prev =>
        prev.map(m => (sentIds.has(m.id) ? {...m, status: 'sent'} : m)),
      );
    }
  };

  const handle = (msg: any) => {
    switch (msg.type) {
      case 'welcome':
        offsetRef.current = msg.server_time - Date.now();
        joinedRef.current = true;
        lastPongRef.current = Date.now();
        setConnected(true);
        setNotice('');
        flushQueue();
        break;
      case 'pong':
        lastPongRef.current = Date.now();
        break;
      case 'presence':
        // The relay tells everyone who is online whenever someone joins or leaves
        setMembers(
          Array.isArray(msg.members)
            ? msg.members.filter((m: any) => typeof m === 'string')
            : [],
        );
        break;
      case 'message':
        onRelayMessage(msg);
        break;
      case 'expired':
        removeMessage(msg.id);
        break;
      case 'error':
        setNotice(`Relay error: ${msg.message}`);
        break;
    }
  };

  const connect = () => {
    if (stoppedRef.current) {
      return;
    }
    const ws = new WebSocket(RELAY_URL);
    socketRef.current = ws;

    ws.onopen = () => {
      retryRef.current = 0;
      ws.send(
        JSON.stringify({
          type: 'join',
          protocol: PROTOCOL,
          device_id: DEVICE_ID,
          name: userName,
        }),
      );
    };

    ws.onmessage = event => {
      try {
        handle(JSON.parse(String(event.data)));
      } catch {
        // ignore anything that is not valid JSON
      }
    };

    ws.onerror = () => {
      setNotice('Cannot reach relay');
    };

    ws.onclose = () => {
      joinedRef.current = false;
      setConnected(false);
      setMembers([]); // the list is out of date once we are disconnected
      if (stoppedRef.current) {
        return;
      }
      const delay = BACKOFF_MS[Math.min(retryRef.current, BACKOFF_MS.length - 1)];
      retryRef.current += 1;
      setNotice(`Offline. Reconnecting in ${delay / 1000}s...`);
      setTimeout(connect, delay);
    };
  };

  useEffect(() => {
    stoppedRef.current = false;
    connect();

    const tick = setInterval(() => {
      const current = Date.now();
      setNow(current);
      setMessages(prev => {
        const kept = prev.filter(m => m.expiresAt > current);
        return kept.length === prev.length ? prev : kept;
      });
      queueRef.current = queueRef.current.filter(m => m.expiresAt > current);
    }, TICK_MS);

    const beat = setInterval(() => {
      if (!joinedRef.current) {
        return;
      }
      if (Date.now() - lastPongRef.current > PONG_TIMEOUT_MS) {
        socketRef.current?.close();
        return;
      }
      rawSend({type: 'ping'});
    }, PING_EVERY_MS);

    return () => {
      stoppedRef.current = true;
      clearInterval(tick);
      clearInterval(beat);
      socketRef.current?.close();
    };
  }, []);

  const handleSend = () => {
    const text = draft.trim();
    if (text.length === 0) {
      return;
    }
    const id = makeId();
    const sentNow = joinedRef.current && rawSend({type: 'message', id, sender: userName, text});

    const msg: Message = {
      id,
      sender: userName,
      text,
      expiresAt: Date.now() + LIFETIME_MS,
      status: sentNow ? 'sent' : 'queued',
    };

    seenRef.current.add(id);
    if (!sentNow) {
      queueRef.current.push(msg);
    }
    setMessages(prev => [...prev, msg]);
    setDraft('');
  };

  const statusLine = connected ? 'Connected to relay' : notice || 'Connecting...';
  const meIndex = members.indexOf(userName); // mark only our own chip as "you"
  const shownMembers = members.slice(0, MAX_CHIPS);
  const extra = members.length - shownMembers.length;

  return (
    <View style={styles.chatContainer}>
      <GlassPanel style={styles.headerPanel}>
        <Text style={styles.header}>CS CHAT ROOM</Text>
        <View style={styles.statusRow}>
          <View style={[styles.dot, connected ? styles.dotOnline : styles.dotOffline]} />
          <Text style={styles.statusText}>{statusLine}</Text>
        </View>

        {connected && (
          <View style={styles.presenceWrap}>
            <Text style={styles.onlineCount}>{members.length} online</Text>
            <View style={styles.chips}>
              {shownMembers.map((m, i) => (
                <View
                  key={`${m}-${i}`}
                  style={[styles.chip, i === meIndex && styles.chipMe]}>
                  <View style={styles.chipDot} />
                  <Text style={styles.chipText}>
                    {i === meIndex ? `${m} (you)` : m}
                  </Text>
                </View>
              ))}
              {extra > 0 && <Text style={styles.moreText}>+{extra} more</Text>}
            </View>
          </View>
        )}
      </GlassPanel>

      <FlatList
        data={messages}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({item}) => {
          const secondsLeft = Math.max(0, Math.ceil((item.expiresAt - now) / 1000));
          const isMine = item.sender === userName;
          return (
            <GlassPanel
              style={[styles.bubble, isMine ? styles.myBubble : styles.otherBubble]}>
              <View style={styles.bubbleTop}>
                <Text style={styles.sender}>{item.sender}</Text>
                <Text style={styles.timer}>{secondsLeft}s</Text>
              </View>
              <Text style={styles.messageText}>{item.text}</Text>
              {item.status === 'queued' && (
                <Text style={styles.queuedText}>Queued, waiting for connection</Text>
              )}
            </GlassPanel>
          );
        }}
      />

      <View style={styles.inputRow}>
        <TextInput
          style={[styles.input, styles.messageInput]}
          placeholder="Type a message"
          placeholderTextColor="#6b7280"
          value={draft}
          onChangeText={setDraft}
        />
        <TouchableOpacity style={styles.sendButton} onPress={handleSend}>
          <Text style={styles.buttonText}>Send</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function App() {
  const [userName, setUserName] = useState<string | null>(null);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.glow, styles.glowTop]} />
      <View style={[styles.glow, styles.glowBottom]} />

      {userName === null ? (
        <JoinScreen onJoin={setUserName} />
      ) : (
        <ChatScreen userName={userName} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: '#000000', overflow: 'hidden'},
  glow: {position: 'absolute', width: 300, height: 300, borderRadius: 150},
  glowTop: {top: -120, left: -100, backgroundColor: 'rgba(255,255,255,0.05)'},
  glowBottom: {bottom: -140, right: -110, backgroundColor: 'rgba(120,120,255,0.08)'},
  panel: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 22,
    padding: 16,
    overflow: 'hidden',
  },
  gloss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '45%',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  center: {flex: 1, justifyContent: 'center', padding: 24},
  joinPanel: {padding: 26},
  brand: {
    fontSize: 34,
    fontWeight: '800',
    color: '#ffffff',
    textAlign: 'center',
    letterSpacing: 6,
    marginBottom: 10,
  },
  subtitle: {fontSize: 15, color: '#9ca3af', marginBottom: 14},
  input: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: '#ffffff',
    marginBottom: 12,
  },
  button: {
    backgroundColor: '#ffffff',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  buttonText: {color: '#000000', fontSize: 16, fontWeight: '700'},
  chatContainer: {flex: 1, padding: 16},
  headerPanel: {marginBottom: 14, alignItems: 'center', paddingVertical: 14},
  header: {fontSize: 18, fontWeight: '800', color: '#ffffff', letterSpacing: 4},
  statusRow: {flexDirection: 'row', alignItems: 'center', marginTop: 6},
  dot: {width: 8, height: 8, borderRadius: 4, marginRight: 6},
  dotOnline: {backgroundColor: '#22c55e'},
  dotOffline: {backgroundColor: '#f59e0b'},
  statusText: {fontSize: 12, color: '#9ca3af'},
  presenceWrap: {marginTop: 10, alignItems: 'center'},
  onlineCount: {fontSize: 13, fontWeight: '700', color: '#22c55e'},
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginTop: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 4,
    margin: 3,
  },
  chipMe: {
    backgroundColor: 'rgba(34,197,94,0.18)',
    borderColor: 'rgba(34,197,94,0.5)',
  },
  chipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#22c55e',
    marginRight: 6,
  },
  chipText: {fontSize: 12, color: '#ffffff'},
  moreText: {fontSize: 12, color: '#9ca3af', alignSelf: 'center', marginLeft: 6},
  listContent: {paddingBottom: 12},
  bubble: {maxWidth: '80%', marginBottom: 10, padding: 12, borderRadius: 18},
  myBubble: {alignSelf: 'flex-end', backgroundColor: 'rgba(255,255,255,0.14)'},
  otherBubble: {alignSelf: 'flex-start'},
  bubbleTop: {flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4},
  sender: {fontSize: 12, color: '#9ca3af'},
  timer: {fontSize: 12, fontWeight: '700', color: '#fbbf24', marginLeft: 12},
  messageText: {fontSize: 16, color: '#ffffff'},
  queuedText: {fontSize: 11, color: '#f59e0b', marginTop: 6},
  inputRow: {flexDirection: 'row', alignItems: 'center'},
  messageInput: {flex: 1, marginBottom: 0, marginRight: 8},
  sendButton: {
    backgroundColor: '#ffffff',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 14,
  },
});