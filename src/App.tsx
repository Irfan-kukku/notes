import './polyfills/TextDecoder';
import 'react-native-get-random-values';
import { install } from 'react-native-quick-crypto';
install();
import React, { useState, useCallback } from 'react';
import { StatusBar } from 'react-native';
import { AppStateShield } from './security/AppStateShield';
import { NotesDecoyScreen } from './screens/NotesDecoyScreen';
import { MessengerScreen } from './screens/MessengerScreen';
import { MediaVaultScreen } from './screens/MediaVaultScreen';
import { PairingScreen } from './screens/PairingScreen';
import { PairingService } from './services/PairingService';
import { FirebaseClient } from './services/FirebaseClient';

type ActiveRoute = 'notes_decoy' | 'pairing' | 'messenger_chat' | 'messenger_vault';

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>('notes_decoy');
  const [roomId, setRoomId] = useState<string | null>(null);
  const [vaultMasterKey, setVaultMasterKey] = useState<Buffer | null>(null);

  const lockMessengerImmediately = useCallback(() => {
    setVaultMasterKey((prevKey) => {
      if (prevKey) {
        prevKey.fill(0);
      }
      return null;
    });
    setRoute('notes_decoy');
  }, []);

  const handleBiometricUnlock = async (unsealedKey: Buffer) => {
    setVaultMasterKey(unsealedKey);
    try {
      await PairingService.ensureAnonymousAuth();
      const pair = await FirebaseClient.getPrivatePairConfig();
      setRoomId(pair.roomId);
      setRoute('messenger_chat');
    } catch {
      setRoute('pairing');
    }
  };

  return (
    <AppStateShield
      isMessengerUnlocked={route !== 'notes_decoy'}
      onImmediateLockRequired={lockMessengerImmediately}
    >
      <StatusBar
        barStyle={route === 'notes_decoy' ? 'dark-content' : 'light-content'}
      />
      {route === 'notes_decoy' || !vaultMasterKey ? (
        <NotesDecoyScreen
          onSecretBiometricUnlockSuccess={handleBiometricUnlock}
        />
      ) : route === 'pairing' ? (
        <PairingScreen onPaired={(id) => { setRoomId(id); setRoute('messenger_chat'); }} />
      ) : route === 'messenger_vault' ? (
        <MediaVaultScreen
          vaultMasterKey={vaultMasterKey}
          onBackToChat={() => setRoute('messenger_chat')}
        />
      ) : (
        <MessengerScreen
          roomId={roomId ?? ''}
          vaultMasterKey={vaultMasterKey}
          onLockBackToNotes={lockMessengerImmediately}
          onOpenMediaVault={() => setRoute('messenger_vault')}
        />
      )}
    </AppStateShield>
  );
}
