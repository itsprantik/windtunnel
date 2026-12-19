# MINI WIND TUNNEL AND DASHBOARD --ESP32 AERO AND DRAG TESTING SYSYTEM

I here built a mini windtunnel and dashboard explaining all the drag and downforce on a car, by creating a wind tunnel for this purpose, the esp is connected to the dashboared throug usb to control the servo , read the values from load sensor etc.
I also has a 3d simulation , in a race track etc

you can add an addition lcd , i have given the testing codes

## About the Project

This project uses a suction-based wind tunnel. An exhaust fan pulls air
through the tunnel, allowing us to observe how airflow interacts with
different models.

An ESP32 collects sensor data and sends it to a dashboard running in
Google Chrome.

### Features
 - Live readings
 - Wing angle adjustable through the dasgh board
 - Inlwet controlled through servo 
 - Fan RPM reading from the fan 
 - Interactive 3d visuals 
 - Fully controllable cars 

**Note:** Wind speed and airflow visualizations on the dashboard are
simulated, not direct measurements from a wind-speed sensor.

## Construction of the tunnel 

The wind tunnel follows a simple airflow arrangement:

`Inlet → Flow Straightener → Test Section → Exhaust Fan`

### Steps 
 

1.  Prepare the base, side panels and top panel.
2.  Assemble the tunnel body to create an enclosed airflow passage.
3.  Make an inlet through which air can enter.
4.  Install a flow straightener to help reduce irregular airflow.
5.  Create the test section where the wing or car model will be placed.
6.  Install the exhaust fan at the outlet so that it pulls air through
    the tunnel.
7.  Secure the joints and check that the test model fits properly.

The exhaust fan should pull air through the tunnel rather than blow
directly onto the test model.
 
## Construction of the wing

The physical wing model is approximately 8 cm long.

1.  Draw an airfoil-shaped outline.
2.  Mark the leading edge, trailing edge and chord.
3.  Cut and shape the wing using a lightweight material.
4.  Smooth the surface.
5.  Attach the wing to the servo-controlled mounting mechanism.
6.  Check that the wing can change its angle.

The servo allows the wing angle to be adjusted during experiments.

## electronic

connect the electronics according to the diagram

![App screenshot](wiring//Wing%20_%20SG90.png)

### Important

-   The ESP32 remains connected to the laptop or computer through USB-C
    while using the dashboard.
-   The USB connection provides serial communication between the ESP32
    and dashboard.
-   The firmware uses a baud rate of 115200.

## Uploading the ESP32 Firmware and calibration


The main firmware is located at:

`WindTunnel/WindTunnel.ino`

### Required Arduino Libraries

Install these libraries through the Arduino IDE Library Manager:

-   ESP32Servo
-   HX711 by Rob Tillaart

### Upload Instructions

1.  Open Arduino IDE.
2.  Open `WindTunnel/WindTunnel.ino`.
3.  Select your ESP32 board.
4.  Select the correct COM port.
5.  Connect the ESP32 using its USB-C cable.
6.  Click Upload.
7.  Wait until the upload completes.

The ESP32 will now read the load cell, control the servos and send
telemetry through USB serial.

### Calibration

Calibration is important because the load cell must convert its raw
readings into meaningful force measurements.

The calibration sketch is located at:

`calibration/calibration.ino`

### Calibration Procedure

1.  Open `calibration/calibration.ino` in Arduino IDE.
2.  Upload it to the ESP32.
3.  Open Serial Monitor.
4.  Set the baud rate to **115200**.
5.  Set the line ending to **Newline**.
6.  Make sure no weight is placed on the load cell.
7.  Send:

`z`

This records the zero reference.

8.  Place a known mass on the load cell. For example, use 100 grams.
9.  Send:

`w 100`

The sketch calculates the calibration factor.

10. Repeat the measurement and average the calibration factors for a
    more reliable result.
11. Copy the final calibration factor into the main firmware:

`WindTunnel/WindTunnel.ino`

Replace the existing `CAL_FACTOR` value with your measured value,
keeping its sign.

12. Set `CALIBRATED` to `true` only after entering the actual
    calibration factor.
13. Upload the main firmware again.

**Important:** Zeroing the load cell and calculating its calibration
factor are two different steps.

## Running the dashboard

The dashboard is built using React, TypeScript, Vite, Tailwind CSS and
Three.js.


### Requirements

-   Node.js and npm
-   Google Chrome
-   Arduino IDE
-   ESP32 connected through USB-C

### Installation

#### Tesy url

~~~

~~~
Clone the repository:

``` bash
git clone https://github.com/itsprantik/windtunnel.git
```

Enter the project directory:

``` bash
cd windtunnel
```

Install dependencies:

``` bash
npm install
```

Start the frontend and backend:

``` bash
npm run dev
```

Open Google Chrome and visit:

`http://localhost:5173`

The backend API runs at:

`http://localhost:3001`

------------------------------------------------------------------------

## 🔗 7. Connecting the ESP32 to the Dashboard

1.  Upload the main ESP32 firmware.
2.  Keep the ESP32 connected to the computer using USB-C.
3.  Close Arduino IDE Serial Monitor if it is open.
4.  Open the dashboard in Google Chrome.
5.  Click **Connect USB**.
6.  Select the ESP32 serial port.
7.  Allow the browser to access the serial connection.

The dashboard can now receive live telemetry from the ESP32.

**Important:** Close Arduino Serial Monitor before connecting through
Chrome because both applications cannot use the same serial port
simultaneously.

## working 

the dash board is easy to use hence you can do all the works 

## Important Files

  File                    Purpose
  ----------------------- ----------------------------------
  `WindTunnel.ino`        Main ESP32 firmware
  `calibration.ino`       Load cell calibration
  `App.tsx`               Main dashboard
  `ActiveAeroScene.tsx`   3D tunnel scene
  `AirflowField.tsx`      Airflow visualization
  `CarModelGLB.tsx`       3D car models
  `carPhysics.ts`         Car-related calculations
  `server/index.js`       Backend and experiment storage
  `package.json`          Project dependencies and scripts

------------------------------------------------------------------------

##  Goal

The goal of this project is to create a compact and affordable wind
tunnel that demonstrates aerodynamic concepts through physical
experiments and digital visualization.

It combines mechanical construction, electronics, embedded programming
and web development into one working project.

Any one can copy and use all the things 

**Built for learning, experimenting and understanding aerodynamics.**

Thanks for seeing.
Made by[@itsprantik](https://github.com/itsprantik) as a fun project for me 