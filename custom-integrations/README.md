# Custom integrations

Runtime drop-in integrations for the Bryan NAS deployment. Deployed copies live in
`/volume1/docker/valet/data/integrations/` on the NAS (that directory is gitignored
runtime state); this folder is the durable, versioned source.

To deploy: copy the files to the NAS data dir and restart the valet container.
No secrets live in these files — credentials come from `config.yaml` / `.env`.
