# MADARA GOLD iOS build

The app is a native iOS shell around the hosted dashboard. It does not duplicate or change the web signal logic.

## Signing requirements

The GitHub Actions workflow builds on a hosted macOS runner. Add these repository Actions secrets in GitHub:

- `IOS_P12_BASE64`: base64-encoded Apple signing .p12 file
- `IOS_P12_PASSWORD`: password for that .p12
- `IOS_MOBILEPROVISION_BASE64`: base64-encoded provisioning profile
- `IOS_TEAM_ID`: Apple Developer Team ID

The provisioning profile must be for the explicit bundle identifier `app.libra5275.ursaminor1477`, and it must include the iPhone UDID if using Ad Hoc distribution. The matching certificate must be included in the profile.

Never commit certificate files, provisioning profiles, or passwords to the repository.

## Build

Open GitHub → Actions → Build MADARA GOLD IPA → Run workflow. Choose `ad-hoc` for an Ad Hoc profile or `development` for a development profile. Download the `MADARA-GOLD-IPA` artifact after the workflow succeeds.

This wrapper needs an internet connection to load the dashboard. The dashboard's live feed and news refresh continue to run in the hosted web app while the app is open.