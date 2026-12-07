# Paw Pulse report website

The `report website/` directory is the final-report website for the existing Team 13 repository. It uses the [Minimal Jekyll theme](https://github.com/pages-themes/minimal), with a responsive report layout and a contents sidebar. The live Paw Pulse telemetry dashboard is a separate application.

## Edit the report

- `index.md`: English report text, all six SRS rows, all five HRS rows, design changes, reflection and sources.
- `_config.yml`: site title, repository, dashboard and GitHub Pages URL configuration.
- `_layouts/report.html`: page structure and report navigation.
- `assets/css/style.scss`: Minimal theme import and report-specific styles.
- `_data/media.yml`: video and image sources, captions and placeholders.
- `_includes/media.html`: renders media, or a labeled placeholder while its source is blank.

The current report is based on README snapshot `adf267d`. Its numerical results are team-reported; this website preparation did not perform additional hardware tests. Timing inferred from firmware scheduling is distinguished from measured timing.

## Add the real video and images

Put original image files in `assets/media/`, then edit the corresponding entry in `_data/media.yml`. For example:

```yaml
exterior:
  type: image
  src: /assets/media/collar-exterior.jpg
  title: Assembled collar · exterior
  alt: Front view of the assembled collar with the LCD operating
  caption: Final prototype, photographed during the integrated demonstration.
```

Paths beginning with `/assets/media/` automatically receive the repository's GitHub Pages base path. Keep `src: ""` for material that is not ready; this displays a placeholder without making a request for a missing file.

For an unlisted YouTube video, use an embed URL:

```yaml
demo-video:
  type: embed
  src: https://www.youtube.com/embed/REPLACE_WITH_VIDEO_ID
  title: Paw Pulse final demonstration
  caption: Final demonstration, under five minutes.
```

Google Drive uses `https://drive.google.com/file/d/FILE_ID/preview`. Check access with the teaching team's account or a signed-out browser as appropriate. To serve a local video, use `type: video` and an MP4 source path. Prefer an external video host for large recordings.

Six image slots are already filled from the GitHub project record: the demo-day exterior, enclosure exploded layout, integrated system diagram, supply-rail scope capture, dashboard and outdoor GPS photo. Original files were copied unchanged; `assets/media/SOURCES.md` records their source paths and commit. Each figure also links to its repository original.

The demo video is included as `assets/media/final-demonstration.mp4` (3 minutes 35 seconds); timing captures remain placeholders. The enclosure illustration is labeled as a design drawing; an actual interior photograph and additional exterior angles still need to be added. The final video must demonstrate key functions, run **five minutes or less**, and have clear audio. Product photographs should show multiple angles, the exterior and the electronics inside.

## Preview locally

Use a working Ruby installation and Bundler; a current Ruby 3.x installation is preferable to macOS's bundled system Ruby.

```sh
cd '/Users/liamli/Desktop/Final project/report website'
bundle install
bundle exec jekyll serve --host 127.0.0.1
```

Open the exact local URL printed by Jekyll. A production-style check is:

```sh
bundle exec jekyll build --strict_front_matter
```

Jekyll writes generated output to `_site/`, which is ignored by Git. Existing notes and photos in `docs/` are outside the report's build source. The published artifact contains the generated website from `report website/`.

## Publish from the same course repository

The workflow [`.github/workflows/report-website.yml`](../.github/workflows/report-website.yml) builds this directory and publishes its output to GitHub Pages. A custom workflow is used because GitHub's branch-folder publishing option accepts only `/` and `/docs`.

1. In the repository's **Settings → Pages**, use **GitHub Actions** as the publishing source.
2. Commit edits to `report website/` on `main`, or merge a pull request containing those edits into `main`.
3. The **Publish report website** workflow builds and deploys automatically. Check its result under **Actions**; a failed build leaves the previous successful website in place.
4. Open the URL reported by the successful deployment. The current repository uses `https://upenn-embedded.github.io/final-project-f26-t13/`. The source directory's name is not part of the website URL. The workflow reads the actual Pages address for each build, including its correct asset base path.

The workflow can also be started manually under **Actions → Publish report website → Run workflow**. The report website is public. Website viewing does not require repository write access; source edits still require the appropriate GitHub repository permissions. Publishing uses GitHub Pages permissions; repository and site visibility are managed separately by the repository administrators.

## Edit from GitHub as a teammate

Anyone with write permission to the repository can open the following files on GitHub, choose **Edit**, and commit to `main` or submit a pull request:

| Change | File or directory |
| --- | --- |
| Report paragraphs, results and tables | `report website/index.md` |
| Image/video links, captions and placeholders | `report website/_data/media.yml` |
| Uploaded image files | `report website/assets/media/` |
| Typography, spacing and colors | `report website/assets/css/style.scss` |
| Report navigation and page layout | `report website/_layouts/report.html` |

After the commit reaches `main`, the workflow publishes it automatically. The report's Markdown is the website content; the root README retains the proposal, sprint history and report summary.

Official instructions: [configuring a publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and [adding a Jekyll theme](https://docs.github.com/en/pages/setting-up-a-github-pages-site-with-jekyll/adding-a-theme-to-your-github-pages-site-using-jekyll).

## Before final submission

The manual requires a viewable video, real product photos, quantified methods/results/evidence for at least three SRS and three HRS items, a conclusion, and an updated README PDF submitted to Gradescope. Empty media slots are preparation aids and do not satisfy the final media requirements.

Open verification items are recorded in the report: timing bounds under concurrent load, module-internal PPG rate, temperature reference accuracy, stationary GPS accuracy, animal-specific step accuracy, the final battery specification and the analog-input/MCU-ADC requirement. Preserve the measured rail extrema and reconcile the separate ripple annotation with the original capture. Add the actual test records rather than replacing a pending result with an assumed pass.
