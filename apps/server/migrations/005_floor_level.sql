-- D-37: storey numbers. Ground floor (EG) 0, above +1, +2 …, below −1, −2 …. The
-- number replaces the plain sort order: it orders floors everywhere and, where no
-- elevation is entered, gives the floor's height. Existing floors get it from their
-- label where that is clear (same rules as guessFloorLevel); others stay empty until
-- an owner enters it.
ALTER TABLE floors RENAME COLUMN sort_order TO level;
ALTER TABLE floors ALTER COLUMN level DROP NOT NULL, ALTER COLUMN level DROP DEFAULT;

UPDATE floors SET level = CASE
  WHEN lower(btrim(label)) ~ '^(eg|erdgeschoss|parterre|hochparterre)$' THEN 0
  WHEN lower(btrim(label)) ~ '^\d+\s*\.?\s*(og|obergeschoss|stock)$' THEN substring(label from '\d+')::int
  WHEN lower(btrim(label)) ~ '^(og|obergeschoss)\s*\d*$' THEN coalesce(substring(label from '\d+')::int, 1)
  WHEN lower(btrim(label)) ~ '^\d+\s*\.?\s*(ug|untergeschoss|kg|kellergeschoss)$' THEN -substring(label from '\d+')::int
  WHEN lower(btrim(label)) ~ '^(ug|untergeschoss|kg|keller|kellergeschoss|souterrain)$' THEN -1
END;

-- The attic goes one above the highest storey found.
UPDATE floors f SET level = coalesce(
    (SELECT max(g.level) FROM floors g WHERE g.house_id = f.house_id AND g.level IS NOT NULL), 0) + 1
  WHERE lower(btrim(f.label)) ~ '^(dg|dachgeschoss|dachstock|estrich)$';

UPDATE floors SET level = NULL WHERE level NOT BETWEEN -9 AND 99;
ALTER TABLE floors ADD CONSTRAINT floors_level_range CHECK (level BETWEEN -9 AND 99);
