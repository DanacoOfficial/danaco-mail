# Danaco Mail: Przegląd architektury

Schemat pokazuje główne części produktu i kierunek żądań. Pomija hosty, adresy i szczegóły realizacji. Opis części zawiera [wersja angielska](architecture.md).

```mermaid
flowchart LR
    U([Użytkownik])
    C0["Klient webowy"]
    C1["Grupa"]
    C2["Rdzeń pocztowy"]
    U --> C0
    C0 --> C1
    C0 --> C2
```

Części produktu:

- Klient webowy
- Grupa
- Rdzeń pocztowy
