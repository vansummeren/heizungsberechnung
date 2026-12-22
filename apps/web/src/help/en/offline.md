# Offline in the cellar

There is often no signal in the boiler room. The app works there anyway: it shows the last state and keeps your entries until the connection is back.

## What works offline {#was-geht}

Once you have opened the app with a connection, it also starts without one. You see the start page, your houses and the balancing in progress as they were when last loaded. A banner at the top says from when that state is.

This help works offline too. Its pictures are only available offline if you have viewed them once with a connection.

Plans, the 3D view and the building envelope need a connection.

## Entries without a connection {#eintraege}

Outdoor temperature, feedback, changes and rollbacks can be recorded offline as well. They show up in the balancing process at once, marked **not sent**, and the recommendation already takes them into account.

As soon as the connection is back, the app sends the entries in order, with the time you made them.

## Entries not accepted {#abgelehnt}

Sometimes the server refuses an entry, e.g. because someone else has changed the value in the meantime or because the weather did not allow the change. Such entries appear in the **Entries not accepted** card with the reason. You can discard them or, where it makes sense, accept them anyway.

## If the app stays offline {#keine-verbindung}

The banner at the top names the reason, e.g. that the app on the server does not answer (**HTTP 502** or **530**: usually it has been stopped) or no answer within 10 seconds. The app tries again every 30 seconds by itself; **Try again** does it at once.

To look for a problem you can switch off **Offline mode** with the **gear** at the top right. The app then no longer shows saved data and always asks the server. If the server cannot be reached, you see the error of the browser or the proxy, and the app does not start. You can only switch the mode on again once the page loads. Entries still waiting are kept and sent as soon as the server answers. The setting applies to this device only.

## Signing out {#abmelden}

Signing out needs a connection, because the server ends the session. Signing out deletes the saved state on the device, including entries not yet sent. The app warns you if something is still waiting. If your session has expired, just sign in again: waiting entries are kept and sent afterwards.
