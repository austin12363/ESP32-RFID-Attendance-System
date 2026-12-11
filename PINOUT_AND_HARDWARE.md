# ESP32 RFID Attendance System — Pinout & Hardware Specification

This reference contains the exact physical and electrical wiring layout for the **ESP32 Standalone RFID Attendance System**. When modifying firmware or pin assignments, respect the hardware buses and bootstrapping restrictions detailed below.

---

## 1. Pin Assignment Table

| Peripheral | Peripheral Pin | ESP32 GPIO / Pin | Voltage Rail | Logical Level | Notes / Constraints |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **MFRC522 RFID Reader** | **VCC** | **3V3** (Pin 1) | **3.3V ONLY** | -- | ⚠️ **DO NOT CONNECT TO 5V!** Destroys RC522. |
| | **RST** | **GPIO 4** (Pin 5) | 3.3V | Active LOW | Moved to GPIO 4 to free GPIO 22 for I2C SCL. |
| | **GND** | **GND** (Pin 2) | 0V | GND | System ground. |
| | **IRQ** | *Unconnected* | -- | -- | Unused (Software polling via `PICC_IsNewCardPresent`). |
| | **MISO** | **GPIO 19** (Pin 10) | 3.3V | SPI | Hardware VSPI MISO. |
| | **MOSI** | **GPIO 23** (Pin 15) | 3.3V | SPI | Hardware VSPI MOSI. |
| | **SCK** | **GPIO 18** (Pin 9) | 3.3V | SPI | Hardware VSPI SCK. |
| | **SDA (SS)** | **GPIO 5** (Pin 8) | 3.3V | Active LOW | Hardware VSPI Chip Select (Slave Select). |
| **16x2 I2C LCD Display** | **GND** | **GND** (Pin 29) | 0V | GND | System ground. |
| *(PCF8574 Backpack)* | **VCC** | **VIN / 5V** (Pin 30) | **5.0V** | -- | ⚠️ Must receive 5V for crisp character contrast. |
| | **SDA** | **GPIO 21** (Pin 11) | 3.3V | I2C | Hardware I2C SDA (400 kHz Fast-Mode). |
| | **SCL** | **GPIO 22** (Pin 14) | 3.3V | I2C | Hardware I2C SCL (Auto-detects address `0x27` / `0x3F`). |
| | **LED Jumper (PWM)** | **GPIO 14** (Pin 26) | 3.3V | PWM | Remove black jumper shunt on I2C backpack. Connect cathode pin to GPIO 14 for smooth PWM dimming. |
| **Tricolor RGB LED** | **Common Anode (+)** | **3V3** (Pin 1) | 3.3V | VCC | Longest pin connected to +3.3V. |
| *(Common Anode)* | **Red Cathode** | **GPIO 25** (Pin 23) | 3.3V | Active LOW | In series with **220 Ω** current-limiting resistor. |
| | **Green Cathode** | **GPIO 26** (Pin 24) | 3.3V | Active LOW | In series with **220 Ω** current-limiting resistor. |
| | **Blue Cathode** | **GPIO 27** (Pin 25) | 3.3V | Active LOW | In series with **220 Ω** current-limiting resistor. |
| **Onboard Blue LED** | **Built-in LED** | **GPIO 2** (Pin 4) | 3.3V | Active HIGH | Flashes briefly on card detection and system events. |
| **Power Input** | **VIN** | **VIN** (Pin 30) | **5.0V** | Power | From 5V Boost output through the SPST Power Switch. |

---

## 2. Hardware Architecture & Buses

```
                       +-------------------+
                       |    ESP-WROOM-32   |
                       |    (30-Pin Dev)   |
                       +---------+---------+
                                 |
        +------------------------+------------------------+
        | VSPI                   | I2C (400 kHz)          | GPIO Control
        v                        v                        v
+----------------+      +------------------+     +-------------------+
| MFRC522 Reader |      | 16x2 I2C LCD     |     | Common Anode RGB  |
| - SCK:  GPIO 18|      | - SDA: GPIO 21   |     | - Red:   GPIO 25  |
| - MISO: GPIO 19|      | - SCL: GPIO 22   |     | - Green: GPIO 26  |
| - MOSI: GPIO 23|      | - PWM: GPIO 14   |     | - Blue:  GPIO 27  |
| - SS:   GPIO 5 |      | (Addr: 0x27/0x3F)|     | (Active LOW)      |
| - RST:  GPIO 4 |      +------------------+     +-------------------+
+----------------+
```

---

## 3. Critical Electrical & Pin Constraints

1. **RC522 Voltage Caution**:
   * The MFRC522 RFID module is strictly rated for **3.3V**. Supplying 5V to its VCC pin will permanently destroy the chip.
   * SPI communication lines (MISO, MOSI, SCK, SS) are 3.3V logic level and directly compatible with ESP32 GPIOs without level shifting.

2. **LCD Display Contrast**:
   * The PCF8574 backpack logic operates happily at 3.3V I2C levels with the ESP32 internal pullups, but the HD44780 liquid crystal fluid requires **5.0V (VIN)** on its VCC pin for readable character contrast.

3. **RGB LED Inversion (Active LOW)**:
   * The terminal uses a **Common Anode** RGB LED.
   * `digitalWrite(pin, LOW)` turns the color **ON**.
   * `digitalWrite(pin, HIGH)` turns the color **OFF**.

4. **PWM Backlight Dimming**:
   * GPIO 14 is driven by the ESP32 LEDC PWM channel (5000 Hz, 8-bit resolution: 0-255).
   * Active state = 255 (full brightness during interactions or card taps).
   * Idle timeout = 10 seconds of inactivity dims backlight smoothly to ~15 (faint glow) to conserve battery power.

5. **Strapping Pins Warning**:
   * Do NOT reassign SPI or I2C lines to GPIO 0, 2, 12, or 15 without checking bootstrapping requirements. GPIO 2 is used only for the built-in flash indicator LED.
