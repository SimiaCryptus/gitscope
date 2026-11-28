In the  "Commit Diff" panel, the "compare against" dropdown seems to cause some kind of memory corruption in chrome. this needs to be documented and then fixed/mitigated. Really there is no reason for this selector.

We want to change the "Commit Diff" panel into a more general "File Viewer" panel that can optionally display the commit diff, or simply the file (resulting from the commit)

We also want a way to provide a prefix filter to the history view, so we only see commits relevant to a selected subtree; the file panel should have a button to focus the ui on that file's history

in the diff viewer we should have buttons to go to the next/previous change

add an alternate history view based on comparing branches; the ui should be shared, this is a special mode of history viewing

the "Working Files" page should use movable panels similar to the "History" page


