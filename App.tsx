import React, {useEffect, useState} from 'react';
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
import NetInfo from '@react-native-community/netinfo';

type Status = 'queued' | 'sent';

type Message = {
  id: string;
  sender: string;
  text: string;
  expiresAt: number; // Time (ms) when this message must disappear
  status: Status; // 'queued' = waiting for a connection, 'sent' = delivered
};

const LIFETIME_MS = 30000; // Every message lives 30 seconds
const TICK_MS = 500; // How often the screen checks for expired messages

// A panel with a glossy highlight across its top half
function GlassPanel({
  style,
  children,
}: {
  style?: object;
  children: React.ReactNode;
}) {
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

function ChatScreen({
  userName,
  isOnline,
}: {
  userName: string;
  isOnline: boolean;
}) {
  const [messages, setMessages] = useState<Message[]>(() => {
    const t = Date.now();
    return [
      {id: '1', sender: 'Ali', text: 'Hi everyone!', expiresAt: t + LIFETIME_MS, status: 'sent'},
      {id: '2', sender: 'Sara', text: 'Can you see this message?', expiresAt: t + LIFETIME_MS, status: 'sent'},
    ];
  });
  const [draft, setDraft] = useState('');
  const [now, setNow] = useState(Date.now());

  // Every half second: update the clock and remove expired messages.
  // This runs even while offline, so queued messages expire on time.
  useEffect(() => {
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      setMessages(prev => {
        const kept = prev.filter(m => m.expiresAt > current);
        return kept.length === prev.length ? prev : kept;
      });
    }, TICK_MS);

    return () => clearInterval(timer);
  }, []);

  // When the connection returns, send everything waiting in the queue.
  // Expired messages are dropped, never sent.
  useEffect(() => {
    if (!isOnline) {
      return;
    }
    const current = Date.now();
    setMessages(prev => {
      const hasQueued = prev.some(m => m.status === 'queued');
      if (!hasQueued) {
        return prev;
      }
      return prev
        .filter(m => m.expiresAt > current)
        .map(m => (m.status === 'queued' ? {...m, status: 'sent'} : m));
    });
  }, [isOnline]);

  const handleSend = () => {
    const text = draft.trim();
    if (text.length === 0) {
      return;
    }
    const sentAt = Date.now();
    const newMessage: Message = {
      id: `${sentAt}-${Math.random()}`,
      sender: userName,
      text,
      expiresAt: sentAt + LIFETIME_MS, // Clock starts when written, not when sent
      status: isOnline ? 'sent' : 'queued',
    };
    setMessages(prev => [...prev, newMessage]);
    setDraft('');
  };

  return (
    <View style={styles.chatContainer}>
      <GlassPanel style={styles.headerPanel}>
        <Text style={styles.header}>CS CHAT ROOM</Text>
        <View style={styles.statusRow}>
          <View style={[styles.dot, isOnline ? styles.dotOnline : styles.dotOffline]} />
          <Text style={styles.statusText}>
            {isOnline ? 'Online' : 'Offline: messages will queue'}
          </Text>
        </View>
      </GlassPanel>

      <FlatList
        data={messages}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({item}) => {
          const secondsLeft = Math.max(
            0,
            Math.ceil((item.expiresAt - now) / 1000),
          );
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
  const [isOnline, setIsOnline] = useState(true);

  // Watch the connection. Airplane mode or no Wi-Fi will flip this to false.
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setIsOnline(state.isConnected === true && state.isInternetReachable !== false);
    });
    return unsubscribe;
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.glow, styles.glowTop]} />
      <View style={[styles.glow, styles.glowBottom]} />

      {userName === null ? (
        <JoinScreen onJoin={setUserName} />
      ) : (
        <ChatScreen userName={userName} isOnline={isOnline} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  glow: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
  },
  glowTop: {
    top: -120,
    left: -100,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  glowBottom: {
    bottom: -140,
    right: -110,
    backgroundColor: 'rgba(120,120,255,0.08)',
  },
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
  center: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  joinPanel: {
    padding: 26,
  },
  brand: {
    fontSize: 34,
    fontWeight: '800',
    color: '#ffffff',
    textAlign: 'center',
    letterSpacing: 6,
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 15,
    color: '#9ca3af',
    marginBottom: 14,
  },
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
  buttonText: {
    color: '#000000',
    fontSize: 16,
    fontWeight: '700',
  },
  chatContainer: {
    flex: 1,
    padding: 16,
  },
  headerPanel: {
    marginBottom: 14,
    alignItems: 'center',
    paddingVertical: 14,
  },
  header: {
    fontSize: 18,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 4,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  dotOnline: {
    backgroundColor: '#22c55e',
  },
  dotOffline: {
    backgroundColor: '#f59e0b',
  },
  statusText: {
    fontSize: 12,
    color: '#9ca3af',
  },
  listContent: {
    paddingBottom: 12,
  },
  bubble: {
    maxWidth: '80%',
    marginBottom: 10,
    padding: 12,
    borderRadius: 18,
  },
  myBubble: {
    alignSelf: 'flex-end',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  otherBubble: {
    alignSelf: 'flex-start',
  },
  bubbleTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sender: {
    fontSize: 12,
    color: '#9ca3af',
  },
  timer: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fbbf24',
    marginLeft: 12,
  },
  messageText: {
    fontSize: 16,
    color: '#ffffff',
  },
  queuedText: {
    fontSize: 11,
    color: '#f59e0b',
    marginTop: 6,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  messageInput: {
    flex: 1,
    marginBottom: 0,
    marginRight: 8,
  },
  sendButton: {
    backgroundColor: '#ffffff',
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 14,
  },
});