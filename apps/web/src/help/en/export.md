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
- **Download JSON**: everything recorded about the house in one file. Meant for further processing or as a backup.

Someone with access to only one balancing process gets only that process's history.
