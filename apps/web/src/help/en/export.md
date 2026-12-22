# Summary and export

The summary shows everything important about your house on one page, e.g. for the installer who later replaces the heating. You can print it or download it as a file.

## Summary {#zusammenfassung}

You find it on the house page under **Summary and export**. It contains:

- the heat generator,
- each heating circuit with slope, parallel shift and the **estimated supply temperature** at −10, −5, 0, 5 and 10 °C,
- the rooms with target temperature, emitters, presets, pipe length and last feedback,
- the pipes, if recorded,
- the history of each balancing process with outdoor temperatures, changes and feedback.

![Heating circuits with estimated supply temperatures](shot:summary-curves)

The supply temperatures are estimates. If you read a minimum supply temperature on the controller, enter it on the circuit; it then appears as well.

## Heat load {#heizlast}

If you recorded the [building envelope](/hilfe/huelle), the summary shows the estimated heat load of the house, its basis (θe, air change rate, thermal bridge allowance), incomplete rooms and the comparison with consumption. The room table shows each room's heat load with area and W/m².

![Building envelope and heat load in the summary](shot:summary-heatload)

## Print, CSV and JSON {#formate}

- **Print / PDF**: opens the browser's print dialog. You can save as PDF there.
- **Download CSV**: rooms and emitters as a table, one row per emitter, with heating curve, pipe length and heat load. The file opens directly in Excel or Numbers.
- **Download JSON**: everything recorded about the house in one file. Meant for further processing; this file cannot be imported.

Someone with access to only one balancing process gets only that process's history.

## Moving to another installation {#umzug}

**Move data** at the very bottom of the start page takes whole houses to another installation of the app.

1. In the old installation, choose the houses and tap **Download transfer file**.
2. Sign in to the new installation, open **Move data** there as well and choose the file.
3. Check the overview and tap **Import**.

Everything recorded about the house comes along: heat generator, heating circuits, rooms and emitters, floors with their **plan images**, pipes, building envelope, consumption and every balancing process with readings, feedback and changes. A process that is running continues in the new place.

People and their access do not come along, because accounts belong to an installation. In the new place the house belongs to you; [invite the others](/hilfe/teilen) again there. Your entries stay yours, and changes made by others keep their name.

> The import always creates new houses and overwrites nothing. If you import the same file twice, you have the house twice. The old house stays until you delete it there; after the move, record new values only in the new place.

Only the owner of a house can export it. The file may be 90 MB at most; with many large plans, export the houses one by one. It is not encrypted: keep it as safe as the plans themselves.
