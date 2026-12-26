# T3 Code

The threads of your coding agents in [T3 Code](https://t3.codes) as chats in Atrium, between your other
chats. You see what an agent does and says, and you steer it from there: on your computer, in the
browser or on your phone.

## Which threads you see

Every thread that T3 Code still has on its list: the ones at work, and the ones that are done and that
you did not put away. When you settle a thread it goes to the archive, in both apps. When it goes on
again it comes back. Threads that an agent started for itself are not shown.

What an agent says while it works is in the chat, but does not count as unread and gives no
notification. The answer at the end does, and so does a question or a request.

## Connecting

T3 Code has to be open on the computer with your projects.

- **In the app on that computer**: Settings, Accounts, add **T3 Code**, and press **Connect T3 Code on
  this computer**.
- **For another computer**: in T3 Code there, open Settings, Connections, and make a pairing link. Paste
  it in Atrium.

You choose between **Read and steer** and **Only read**. With the second one Atrium gets a key that
cannot do more, whatever happens to it.

When the app shows the chats of [the cloud](cloud.md) or an [always-on Atrium](always-on.md), that one
has to reach your computer. Turn on **T3 Connect** in the settings of T3 Code first; Atrium then uses
that address by itself. An address without encryption (`http://`) only works for this computer and your
own network.

## What you can do

| | |
| --- | --- |
| Write | Your message goes to the agent, with photos and files if you want |
| While it works | A message goes to it at once, or waits until it is done. You choose that per chat |
| The queue | Send a waiting message now, or remove it |
| A request for permission | Allow or decline it above the message field |
| A question | Choose an answer, or just type it |
| A plan | Read it, and have it carried out |
| **Stop** | Ends the work that is going on, and holds the queue |
| **Model and access** | Another model, what the agent may do without asking, and planning first |
| **Settle** | Puts the thread away, the same as archiving the chat |
| **New agent** | Starts one in a project, in a worktree if you want |
| **Open in T3 Code** | For everything else: changes in files, the terminal, pull requests. In the app |

The name of the chat, pinning and reading go to T3 Code as well.

## What does not work

- **The computer has to be on**, with T3 Code open. When it is not, you read what is there, and Atrium
  connects again when it is back.
- What an agent only accepts in T3 Code itself, such as signing in somewhere, you do there. The chat
  says so.
- An agent can only get other access while it does not work.
- You cannot edit or delete a message, or react to it.
- **A browser that opens one of your computers can only read** the agents there. In the browser you steer
  them when your chats are in the cloud or on an always-on Atrium. See
  [web.md](web.md#what-a-browser-cannot-do).

## Before you connect it to a server

An agent can change files and run commands on your computer. Whoever can steer it can do so too.

- Atrium keeps a key to T3 Code with the sign-ins of your networks. Without the cloud it stays on your
  computer.
- In the cloud or on an always-on Atrium the key is on that server. Whoever takes over the running
  server, or a device that is signed in to your Atrium account, could let your agents work. If that is
  too much, choose **Only read**, or connect T3 Code only in an app that shows the chats of its own
  computer.
- The key belongs to a private key that Atrium makes when it connects and never sends, so a key that
  somebody copies from the traffic is of no use.
- The key can read threads and steer agents. It cannot use the terminal, read files outside a thread or
  change the settings of T3 Code.
- Take it back at any time: remove the account in Atrium, or the session **Atrium** in T3 Code, Settings,
  Connections.

What goes where is in [privacy.md](privacy.md). The routes are in the [local API](api.md#coding-agents-of-t3-code).

The code: `core/internal/t3code` (the connection), `core/internal/bridges/coder.go`,
`core/internal/api/coder.go` and `app/src/renderer/src/features/coder`.
