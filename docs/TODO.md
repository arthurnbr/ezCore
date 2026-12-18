# TODO — ezCORE

## Hardware

- [ ] **Dock / Adaptateur nomade — support USB-C ↔ USB-C (résistances CC 5,1 kΩ)**
  - Le jack USB-C 4 fils actuel (Jinbeili `USB-20C-F-06F12L-4P`, voir `docs/bom_sourcing.md` §7 et `README.md`) n'intègre pas les résistances de pull-down **5,1 kΩ sur CC1 et CC2** vers GND.
  - Conséquence actuelle : seul un câble **USB-A → USB-C** fournit le 5 V ; un câble **USB-C ↔ USB-C** ou un chargeur USB-C PD ne s'active pas.
  - Action prévue : passer sur une embase USB-C 6P/16P (ou mini-PCB adaptateur dans le dock/nomade) intégrant **2 × 5,1 kΩ (CC1→GND, CC2→GND)** pour compatibilité native USB-C ↔ USB-C.
