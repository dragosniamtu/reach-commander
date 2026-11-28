# Mobile file list

The requested layout is one visual column in each file pane on mobile: an icon and full file/folder name, followed by smaller metadata from the existing extension, size, modified and attributes columns. Use the shell's existing `max-width: 900px` breakpoint. Desktop retains its five-column table.

Reflow the existing rows and cells with CSS instead of maintaining a second list or duplicating directory data. Names and metadata wrap to fit the pane. Display Folder/File when there is no extension, and Parent folder for the navigation row. Omit unavailable metadata on mobile. Preserve table accessibility with explicit roles when changing CSS display modes.

Replace the column header buttons on mobile with a native Sort by selector and a direction button, connected to the existing sort event. Preserve the selected column/direction when resizing. Keep existing selection, keyboard navigation, double-click opening, context menus and pane state.

Remove the outer shell's desktop minimum width on mobile as well as the table minimum width. Give the stacked mobile layout a definite height of at least 1022px (50px toolbar, 900px pane area, 31px status and 41px command bar) so each pane retains an independent scroll area when rows wrap. The page can scroll vertically between panes.

Alternatives considered: duplicated mobile markup would create two sets of rows and event bindings; horizontal scrolling would not satisfy the requested single-column layout. Reflowing the existing markup is the smallest change.

Verify phone widths of 320px and 390px, compact/tablet widths, and desktop. Check long filenames, folders, parent navigation, metadata, sorting, selection and all three themes. No API, worker or deployment changes are needed.
