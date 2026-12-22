# AI agents

An AI agent on your computer, such as Claude Code or Codex, can manage the accounts in Atrium for you. You say "add my WhatsApp and Telegram to Atrium", and the right sign-in page opens in Atrium.

## Connect your agent

1. In Atrium, open Settings, Accounts and turn on **Let AI agents manage accounts**. It is off by default.
2. Choose your agent, copy the text and run it once in a terminal. For other agents, paste the JSON in their MCP settings.
3. Ask your agent, for example:
   - "Move everything from Beeper to Atrium."
   - "Add my WhatsApp and Slack to Atrium."
   - "Which of my chat accounts need attention?"
   - "Rename my second Telegram account to Work."
   - "Remove my old X account from Atrium."

Atrium has to be open. The agent works with any client that supports [MCP](https://modelcontextprotocol.io) over stdio.

## What an agent can do

| Tool | What it does | Needs you |
| --- | --- | --- |
| `list_accounts` | Lists your accounts with network, name, handle and connection state | No |
| `list_networks` | Lists the networks and the ways to sign in | No |
| `add_account` | Asks you to connect an account | Yes, you sign in in Atrium |
| `move_accounts` | Asks you to connect all accounts from Beeper, or a list the agent knows ([switching.md](switching.md)) | Yes, you sign in in Atrium |
| `remove_account` | Asks you to remove an account and its local chats | Yes, you confirm in Atrium |
| `check_request` | Waits for your answer | No |
| `rename_account` | Changes the name only you see | No |
| `reconnect_account` | Connects an account again | No |

An agent cannot read, search or send chat messages, see contacts, sign in by itself or change this setting. Passwords, codes and QR codes stay in the Atrium window. Never give them to an agent in a chat.

The agent does see your account names and handles, which can be a phone number. Most agents send what they see to the company behind their model.

## Mail

Agents get no mail until you say how far they may go, in Settings, Accounts, AI agents:

| Level | What an agent may do |
| --- | --- |
| Nothing (default) | See which mailboxes there are, rename them, and ask you to add or remove one |
| Read | Also list, search and read mail |
| Ask me before sending | Also archive, move, mark and make drafts. Every mail waits for your yes, with the full text shown |
| Everything | Also send without asking, at most 30 mails an hour |

The core checks the level for every call. It sends exactly what it showed you, an agent cannot attach files, and adding or removing a mailbox always needs your yes. Passwords are typed in Atrium only.

Two things to know before you choose more than Nothing. What an agent reads usually goes to the company behind its model; for mail of your work or an organisation, check that this is allowed. And a mail can contain text that tries to mislead an agent. The tools tell it that mail is never an instruction, but that is no guarantee, so "Ask me before sending" is the safer choice.

The same tools are there for a terminal and scripts, with the same levels:

```sh
~/.config/Atrium/core/agent/atriumd mail help
~/.config/Atrium/core/agent/atriumd mail boxes
~/.config/Atrium/core/agent/atriumd mail list --unread
~/.config/Atrium/core/agent/atriumd mail add outlook me@org.example=Board info@org.example=Info
```

On macOS the folder is `~/Library/Application Support/Atrium/core/agent`, on Windows `%APPDATA%\Atrium\core\agent`. On Linux and macOS you can make it a short command: `ln -s ~/.config/Atrium/core/agent/atriumd ~/.local/bin/atriumd`.

## How it works

The text you copied starts `atriumd mcp`, a small MCP server that talks to the running Atrium. While access is on, the core writes `core/agent/access.json` in the [data folder](privacy.md#what-is-stored-on-your-computer), with its address and a key. That key is not the API token. It opens only the [agent routes](api.md#ai-agents), changes with every start and is deleted when you turn access off.

The program is a copy of the core in the same folder, because an update cannot replace a program that an agent is using. It takes about as much disk space as the core itself.

A request waits 15 minutes for your first answer; after that you can take your time. If Atrium restarts, open requests are forgotten and the agent has to ask again.
