# Outils de génération

Ordre complet et commandes : `README.md` § Régénérer.

- `gen_sch.py` : écrit `MeshTag.kicad_sch` (composants, nets, champs LCSC/MPN).
- `build_pcb.py` : place les 24 empreintes (22 du schéma + trous de centrage H1/H2) par
  le centre de leurs pastilles, dessine le contour 36 × 24, les zones interdites (antenne
  BLE, bords), les règles JLC et les légendes de sérigraphie. `finalize` (appelé par
  `route_pcb.sh`) éloigne les vias de leurs pastilles, coule les plans GND, ajoute les
  vias de couture et remplit les zones.
- `route_pcb.sh` : DSN → Freerouting → SES, `finalize`, DRC complète avec parité schéma ;
  échoue (et écrit `hardware/drc_failed.rpt`) au moindre écart.
- `gen_3d_models.py` : STEP des pièces sans modèle fournisseur (pogo, batterie, USB-C du dock).
- `export_step.py` : `fab/MeshTag_PCB.step` et `fab/MeshTag_PCB_noUSBC.step`.
- `export_jlc.py` : `fab/jlc/` (gerbers + perçages zippés, BOM et CPL de la face avant).
- `export_docs.sh` : `fab/schematic.png`, `fab/render_top.png`, `fab/render_bottom.png`.

Freerouting 2.6 (JRE ≥ 23) :
https://github.com/freerouting/freerouting/releases ; le jar va dans
`~/.local/share/freerouting/freerouting.jar` ou dans `FREEROUTING_JAR`.
