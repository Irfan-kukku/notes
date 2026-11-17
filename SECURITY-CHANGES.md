# Folio Notes — private 2-user continuation

## Completed in this revision
- Messenger screen no longer starts with demo chat messages.
- Outgoing text/voice/snap payloads are routed through `MessagingService.sendEncryptedPayload()`.
- Incoming Firestore ciphertext is decrypted by `SignalE2EEEngine` before it reaches the UI.
- The messenger initializes the persistent Signal identity and publishes the local public pre-key bundle before fetching the peer bundle.
- Conversation participant order is now preserved exactly from `privatePair/config`, avoiding Firestore list-order mismatches.
- Presence is connected to the existing Firestore presence collection so the peer Stickman can reflect idle/typing/selfie states.
- Typing state is written to the local user's presence document; no message plaintext is sent as presence data.
- Firebase rules continue to enforce a pair with exactly two authorized UIDs and reject third-party message creation.

## Important deployment requirement
Provision `privatePair/config` in the Firebase project with exactly two Firebase Auth UIDs and the single room ID. The document must not be writable by either client.

Each device must be authenticated as one of those two Firebase users before entering the real messenger.
\n## Reliability hardening in this revision
- Pairing-code input is validated as exactly 8 characters before the callable is invoked.
- Simultaneous first-launch pairing is handled with a bounded pre-key publication retry window, avoiding a race where one device enters the chat before the other has uploaded its public bundle.
- Leaving the messenger explicitly writes the local presence as `offline`.
- The header search control no longer mutates the peer's typing state.
- Firestore message updates now explicitly pin sender, recipient, ciphertext, and Signal message type to their original values.
