# Eaubjets parisiens insolites

## Fontaine Wallace

A 3D scan of a Paris fountain doubles as a moka pot. Drag to rotate, pinch or scroll to zoom, and try the seven finishes and four settings. Turn on **Heat**, then open the lid to see the coffee brew.

**OBJ** opens a preview of the printable model. The download is a single uncolored piece with the lid closed, 160 mm tall on a 96 mm base. Import in millimetres and check the canopy for overhangs that need support.

## Publish with GitHub Pages

1. Extract the ZIP and upload its contents to your repository. Keep `index.html`, `style.css`, `viewer.js`, `moka.js` and the complete `assets/` folder together at the repository root.
2. Commit the files to your publishing branch, usually `main`.
3. In the repository, open **Settings → Pages**. Choose **Deploy from a branch**, select that branch and **/(root)**, then click **Save**.
4. Once deployment finishes, open the site from the Pages settings.

The site uses relative paths and needs no build step. The included `.nojekyll` file lets Pages serve the files directly. The viewer offers only the OBJ as a download. Publishing the site also makes the GLB and other browser assets accessible to site visitors.

See [GitHub’s instructions for choosing a publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Preview locally

In a terminal, open the folder containing `index.html` and run

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the local viewer](http://127.0.0.1:8000/) in a WebGL 2 browser. The browser loads the 3D model over HTTP. Opening `index.html` directly from disk may block that request.

## Files and credits

- `viewer.js` handles the camera, lighting, finishes, water and lid.
- `moka.js` generates the grate, heating effect, coffee and steam.
- `assets/` contains the interactive GLB, printable OBJ, previews, illustrated backgrounds and typeface. The studio background is drawn in CSS.
- The title uses Fleur De Leah, distributed under the [SIL Open Font License](assets/FleurDeLeah-OFL.txt).
- The information panel links to the [List of Wallace fountains in Paris](https://fr.wikipedia.org/wiki/Liste_des_fontaines_Wallace_de_Paris) on French Wikipedia.
