PROGRAM main
VAR
    part_present AT %QX0.0 : BOOL := FALSE;
    clamp_ok AT %QX0.1 : BOOL := FALSE;
    robot_clear AT %QX0.2 : BOOL := FALSE;
    device_ready AT %QX0.3 : BOOL := FALSE;
    request AT %QX0.4 : BOOL := FALSE;
END_VAR

request := part_present AND clamp_ok AND robot_clear AND device_ready;

END_PROGRAM
