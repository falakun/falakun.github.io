# Data packs

The live view reads extra content from **data packs**: JSON files that list verse and hadith references, Arabic star names, navigation routes and timeline events. Each record carries its own source and citation, and the page shows that citation next to the record. Nothing in a pack is shown without it.

The page reads packs and shows them. It does not write packs, and it does not add content of its own to them.

## Where the page looks

1. The page loads a **pack index** from `packs/index.json` in this repository.
2. A different index can be given in the address: `https://ilm-studio.github.io/?packs=<index URL>`. The URL must be `https://` (or a path on this site), and the server that hosts it must allow cross-origin reads (`Access-Control-Allow-Origin`) when it is on another domain.
3. Pack URLs inside an index are resolved relative to the index, so an index and its packs can sit together in one folder or repository.

While no pack is connected, the Data packs group in the Layers panel reads "Not connected" and nothing else changes.

## Pack index

```json
{
  "format": "ilm-pack-index",
  "version": 1,
  "packs": ["star-names.json", "https://example.org/packs/timeline.json"]
}
```

## Pack

Every pack has the same envelope:

| Field | Type | Required | Meaning |
|---|---|---|---|
| `format` | `"ilm-pack"` | yes | Marks the file as a pack. |
| `version` | `1` | yes | Format version. A change that breaks readers raises it. |
| `type` | text | yes | One of `verses`, `hadith`, `star-names`, `navigation`, `timeline`. |
| `id` | text | yes | Lower-case letters, digits, dots and dashes, unique across packs. |
| `title` | text | yes | Shown in the Layers panel. |
| `licence` | text | yes | Licence of the pack's content. |
| `publisher` | text | no | Who publishes the pack. |
| `records` | list | yes | The records, described below. |

### Fields on every record

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | text | yes | Unique within the pack. |
| `source.title` | text | yes | Name of the source work. |
| `source.citation` | text | yes | The citation the page shows, exactly as it should read. |
| `source.url` | https URL | no | Link for the citation. |
| `links` | list of text | no | Objects in the live view the record belongs to (see below). |
| `note` | text | no | Short text shown with timeline records. |

**Object ids for `links`:** `sun`, `moon`, `mercury`, `venus`, `earth`, `mars`, `jupiter`, `saturn`, `uranus`, `neptune`, `galactic-centre`, `hip:<Hipparcos number>` for a star, `norad:<catalogue number>` for a satellite, and `event:<record id>` for a timeline event. Tapping an object shows every record linked to it.

### `verses`

| Field | Type | Required |
|---|---|---|
| `ref.surah` | whole number 1 to 114 | yes |
| `ref.ayah` | whole number from 1 | yes |
| `ref.to` | whole number, last ayah of a range | no |
| `arabic` | text | yes |
| `translation.text`, `translation.lang` | text | no |
| `translation.translator`, `translation.licence` | text | yes when `translation` is given |

### `hadith`

| Field | Type | Required |
|---|---|---|
| `collection` | text | yes |
| `number` | text, the collection's own numbering | yes |
| `grading.grade`, `grading.by` | text | no |
| `arabic` | text | yes |
| `translation` | as for verses | no |

### `star-names`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `catalogue.hip` | whole number | one of the two | Hipparcos number; the page matches stars by it. |
| `catalogue.gaia` | text | one of the two | Gaia DR3 source id, kept for later use. |
| `name_ar` | text | yes | Shown as the star's label in the Sky view. |
| `transliteration`, `meaning` | text | no | Shown when the star is tapped. |

### `navigation`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `name` | text | yes | Route name. |
| `waypoints` | list of `[lat, lon]` in degrees | yes, at least two | Drawn on the Earth. |
| `stars` | list of Hipparcos numbers | no | Stars used on the route. |
| `method` | text | no | How the route was navigated. |

### `timeline`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `title` | text | yes | |
| `kind` | text | yes | `measured`, `historical`, `scriptural` or `projection`. Each kind has its own marker colour. |
| `when.year` | number | yes | Astronomical year: 0 is 1 BCE, negative years are earlier. |
| `when.end` | number | no | Last year of a period. |
| `when.approx` | true or false | no | Shown as "about". |

Events between 1850 and 2100 appear as markers on the timeline slider.

## Checking a pack

```sh
node tools/validate-pack.js packs/index.json packs/*.json
```

The command lists every problem with its place in the file and exits with 1 when any file fails. The page runs the same checks: a pack with a problem is left out and the problem is written to the browser console.
