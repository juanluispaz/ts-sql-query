import { MYSQL_MARIADB_ERROR_NUMBER_GROUPS, mySqlMariaDBErrorNumberMeaningsOf, type MySqlMariaDBErrorNumberGroup } from './MySqlMariaDBErrorNumbers.js'

/** The error numbers whose meaning is only MariaDB's: the ones MySQL doesn't have or gives to another error. */
const MARIADB_ERROR_NUMBER_GROUPS: readonly MySqlMariaDBErrorNumberGroup[] = [
    ['check', [4025]],
    ['too long', [1917, 4159, 4160, 4202]],
    ['out of range', [1916, 4103, 4127]],
    ['invalid json', [4035, 4036, 4037, 4038, 4039, 4041, 4042, 4044, 4045, 4046, 4048, 4049, 4050, 4051, 4076, 4176, 4178, 4179, 4186, 4193]],
    ['invalid encoding', [1922, 1977]],
    ['invalid format', [1919, 1921, 1958, 4098, 4203, 4204]],
    ['invalid value', [1918, 4054, 4055, 4066, 4070, 4078, 4079, 4101, 4102, 4104, 4153, 4164]],
    ['sequence limit', [4084]],
    ['table not found', [1932, 4092]],
    ['index not found', [4206, 4222]],
    ['role not found', [1976]],
    ['sequence not found', [4091]],
    ['trigger not found', [4031]],
    ['object already exists', [1934, 1968, 1973, 1975]],
    ['duplicate identifier', [4004, 4010, 4134, 4163]],
    ['cardinality', [4002, 4099, 4196, 4201]],
    ['invalid parameter', [1912, 4080, 4187]],
    ['missing parameter', [4125]],
    ['routine', [4027, 4028, 4183]],
    ['permission denied', [1961, 1962, 1979, 4166]],
    ['account locked', [4150, 4151]],
    [
        'external data source',
        [
            1935, 1936, 1937, 1938, 1939, 1940, 1941, 1942, 1943, 1945, 1946, 1947, 1948, 1949, 1950, 1951, 1952, 1955, 1956, 1963, 1966, 3001, 3002, 3017,
            3021, 3023, 3030, 4052, 4056, 4067, 4068, 4072, 4073, 4088, 4168, 4175, 4188, 4189, 4226,
        ],
    ],
    ['statement timeout', [1931, 1969, 4192]],
    ['connection', [1927]],
    ['disk full', [4139]],
    ['resource limit', [1920, 4075, 4210]],
    ['too many statement elements', [4003]],
    ['statement too long', [4026]],
    ['configuration', [1911, 3027, 4065, 4167, 4182, 4185, 4200]],
    ['database corrupted', [4064]],
    ['sequence corrupted', [4085, 4086]],
    [
        'feature not supported',
        [1907, 1910, 1925, 1970, 1971, 4022, 4032, 4047, 4053, 4057, 4058, 4063, 4069, 4111, 4120, 4132, 4137, 4138, 4165, 4184, 4194, 4195, 4223, 4225],
    ],
    [
        'invalid definition',
        [
            1901, 1903, 1904, 1905, 1967, 4005, 4008, 4009, 4011, 4012, 4013, 4014, 4015, 4016, 4017, 4018, 4019, 4020, 4021, 4023, 4024, 4030, 4095, 4096,
            4108, 4110, 4113, 4116, 4119, 4121, 4123, 4126, 4128, 4130, 4131, 4152, 4154, 4155, 4157, 4169, 4170, 4171, 4174, 4180, 4191, 4197, 4198, 4199,
        ],
    ],
    ['invalid reference', [1980, 4007, 4029, 4100, 4221]],
    ['invalid grouping', [1981, 4074]],
    ['invalid identifier', [4081, 4083]],
    ['invalid statement context', [1165, 1923, 1930, 1933, 1954, 4105, 4106, 4140, 4144, 4172, 4177, 4205, 4224]],
    ['active transaction', [1929, 1953, 4059]],
    ['transaction rolled back', [1964, 4060]],
    ['transaction outcome unknown', [4173]],
    ['unsupported transaction operation', [4061]],
    ['wrong object type', [1965, 4089, 4090, 4124]],
    ['object invalid state', [1924, 4087, 4135, 4145, 4146, 4147, 4148, 4149]],
    ['object in use', [4227]],
]

/** What each error number means on MariaDB. */
export const MARIADB_ERROR_NUMBER_MEANINGS = mySqlMariaDBErrorNumberMeaningsOf(MYSQL_MARIADB_ERROR_NUMBER_GROUPS, MARIADB_ERROR_NUMBER_GROUPS)
