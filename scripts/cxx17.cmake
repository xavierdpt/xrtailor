# Injected through CMAKE_PROJECT_INCLUDE into dependencies that hardcode an older
# C++ standard. jsoncpp only compiles its std::string_view overloads as C++17,
# and XRTailor, which is C++17, needs them at link time.
set(CMAKE_CXX_STANDARD 17)
