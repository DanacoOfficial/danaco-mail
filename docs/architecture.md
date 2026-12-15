# Danaco Mail: Architecture overview

The diagram shows the main parts of the product and the direction of requests. It omits hosts, addresses and implementation details.

```mermaid
flowchart LR
    U([User])
    C0["Web client<br/><small>mail in the browser</small>"]
    C1["Group<br/><small>shared mailboxes and teams</small>"]
    C2["Mail core<br/><small>delivery and storage</small>"]
    U --> C0
    C0 --> C1
    C0 --> C2
```

| Part | Role |
|---|---|
| Web client | mail in the browser |
| Group | shared mailboxes and teams |
| Mail core | delivery and storage |
