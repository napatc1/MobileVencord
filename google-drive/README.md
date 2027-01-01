# Upload big Discord files to your Google Drive

For the **BypassUploadLimit** plugin in napatc1's Rain build. You do this once, and it's easiest on a computer.

1. Open <https://script.google.com> with the Google account that should hold the files, and press **New project**.
2. Delete what's there, paste all of [script.js](script.js), and press **Save**.
3. Open **Project Settings** (the gear on the left), tick **Show "appsscript.json"**, go back to the editor, open that file, replace everything in it with [appsscript.json](appsscript.json), and save. This limits the script to files it made itself, so Google never asks for access to the rest of your Drive.
4. Pick **setup** next to Run and press **Run**. Allow the permissions. Google warns that the app isn't verified, because you just made it yourself: press **Advanced**, then **Go to (project name)**.
5. Wait for "All good!" at the bottom.
6. Press **Deploy > New deployment**, choose **Web app**, set **Execute as: Me** and **Who has access: Anyone**, and press **Deploy**.
7. Copy the **Web app URL** (it ends in `/exec`).
8. In Rain open **BypassUploadLimit**, set **File Host** to **Google Drive**, paste the URL and press **Check connection**.

Keep the URL private: anyone who has it can add files to your Drive. To stop it, open the project and press **Deploy > Manage deployments > Archive**.

Files go in a folder called **Discord uploads**, use your Drive storage, and can be opened by anyone who has the link. Delete a file from that folder and its link stops working.
