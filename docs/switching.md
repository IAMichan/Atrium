# Switching from Beeper or another app

Atrium can connect all the accounts you use elsewhere in one go. Open Settings, Accounts and choose **Bring accounts over from another app**, or let [your AI agent](ai-agents.md) start it.

1. **Make the list.** For Beeper, choose **Read my accounts from Beeper** and approve Atrium in the page that opens. For any other app, choose the networks you use. Accounts that are already in Atrium are turned off.
2. **Sign in.** Atrium takes you through the accounts one after another. You can skip one or choose another way to sign in.
3. **Check the result.** You see what was connected and can try the skipped ones again.

## What comes over, and what does not

- **Accounts:** yes. You sign in to each network once more, because a sign-in cannot be copied out of another app.
- **Messages:** Atrium loads what each network itself sends to a new device. How far back that goes differs per network. Messages that only exist in the other app do not come over.
- **Labels, pins, archive and scheduled messages of the other app:** no.
- **Networks Atrium does not have yet:** no. The list names them.

The other app keeps working and nothing in it changes. Two apps with the same account count as two linked devices, and some networks have a limit for those. Read the [risks](../README.md#risks) of unofficial clients first.

## Reading from Beeper

Beeper Desktop has to be open on this computer with its Desktop API turned on (Beeper settings, Integrations). Atrium asks for read access, reads the list of accounts and gives the access back right away. It does not ask Beeper for chats or messages.
